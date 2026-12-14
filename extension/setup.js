// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

import {DEFAULT_MODEL, KNOWN, MODEL_FILES, modelInUse} from './speechModels.js';

// The setup assistant's logic for Voice Hold (the extension carries a copy;
// the source of truth is github.com/d101c/hold-setup).
//
// Everything happens in the preferences process, with GNOME libraries and
// no subprocess: files are downloaded with libsoup, checked against the
// SHA-256 of the manifest, unpacked with libgnome-autoar, and a D-Bus
// service file is written so the engine runs with the system Python.
//
// Layout (XDG data dir, ~/.local/share by default):
//   hold/pylib/            unpacked Python wheels
//   hold/downloads/        archives while they are being fetched
//   voice-hold/models/     speech models (where voice-hold-engine looks)
//   dbus-1/services/       org.griffit.VoiceHold.service

// Pinned on a release tag of hold-setup, never on a moving branch. Read only
// after a click on Install.
export const MANIFEST_URL = 'https://raw.githubusercontent.com/d101c/hold-setup/v0.10-pre1/manifest.json';
const CHUNK = 256 * 1024;

export function dataDir() {
    return GLib.get_user_data_dir();
}

export function paths(base = dataDir()) {
    return {
        base,
        hold: GLib.build_filenamev([base, 'hold']),
        pylib: GLib.build_filenamev([base, 'hold', 'pylib']),
        downloads: GLib.build_filenamev([base, 'hold', 'downloads']),
        models: GLib.build_filenamev([base, 'voice-hold', 'models']),
        services: GLib.build_filenamev([base, 'dbus-1', 'services']),
    };
}

// -- system Python ---------------------------------------------------------------

// {exe, version: '3.14', tag: 'cp314'} from the python3 symlink, or null.
export function systemPython(exe = '/usr/bin/python3') {
    const f = Gio.File.new_for_path(exe);
    let target = null;
    try {
        const info = f.query_info('standard::symlink-target,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        target = info.get_symlink_target() ?? exe;
    } catch {
        return null;
    }
    const m = /python(\d+)\.(\d+)/.exec(target ?? '');
    if (!m)
        return null;
    return {exe, version: `${m[1]}.${m[2]}`, tag: `cp${m[1]}${m[2]}`};
}

export function versionAtLeast(version, min) {
    const [a, b] = version.split('.').map(Number);
    const [c, d] = min.split('.').map(Number);
    return a > c || (a === c && b >= d);
}

// -- state -------------------------------------------------------------------------

function exists(path) {
    return GLib.file_test(path, GLib.FileTest.EXISTS);
}

function serviceState(p, busName, module) {
    const file = GLib.build_filenamev([p.services, `${busName}.service`]);
    if (!exists(file))
        return 'missing';
    try {
        const [, bytes] = GLib.file_get_contents(file);
        const text = new TextDecoder().decode(bytes);
        if (text.includes(p.pylib) && exists(GLib.build_filenamev([p.pylib, module])))
            return 'assistant';
        return 'external';     // pipx, a venv: not ours, but there
    } catch {
        return 'missing';
    }
}

// -- speech models ---------------------------------------------------------------

// The speech models whose folder holds every file (speechModels.js).
export function installedModels(p) {
    return KNOWN.filter(id => MODEL_FILES.every(f => exists(GLib.build_filenamev([p.models, id, f]))));
}

// The model the user chose: the engine reads the same file (models.py).
export function chosenModel(p) {
    try {
        const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([p.models, 'choice']));
        const name = new TextDecoder().decode(bytes).trim();
        return KNOWN.includes(name) ? name : '';
    } catch {
        return '';
    }
}

export function writeChoice(p, id) {
    GLib.mkdir_with_parents(p.models, 0o755);
    GLib.file_set_contents(GLib.build_filenamev([p.models, 'choice']), `${id}\n`);
}

// Delete an installed model's folder (its files only: the folder is flat).
export function removeModel(p, id) {
    if (!KNOWN.includes(id))
        return;
    const dir = Gio.File.new_for_path(GLib.build_filenamev([p.models, id]));
    const wipe = folder => {
        const e = folder.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        let info;
        while ((info = e.next_file(null)) !== null) {
            const child = folder.get_child(info.get_name());
            if (info.get_file_type() === Gio.FileType.DIRECTORY)
                wipe(child);
            child.delete(null);
        }
        e.close(null);
    };
    try {
        wipe(dir);
        dir.delete(null);
    } catch (e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            throw e;
    }
}

function vadPresent(p) {
    return exists(GLib.build_filenamev([p.models, 'silero_vad.onnx']));
}

// Synchronous, cheap: what is installed where.
export function detect(manifest, base = dataDir()) {
    const p = paths(base);
    const voice = serviceState(p, manifest?.voice?.bus_name ?? 'org.griffit.VoiceHold', manifest?.voice?.module ?? 'voice_hold_engine');
    const installed = installedModels(p);
    const chosen = chosenModel(p);
    return {
        python: systemPython(),
        voice: {
            service: voice,
            // Something to dictate with: a complete model and the VAD.
            models: installed.length > 0 && vadPresent(p),
            installed,
            chosen,
            inUse: modelInUse(installed, chosen),
        },
    };
}

// -- HTTP ------------------------------------------------------------------------------

let session = null;
function soup() {
    if (!session)
        session = new Soup.Session({user_agent: 'hold-setup/1', timeout: 60});
    return session;
}

function readAll(stream, cancellable) {
    return new Promise((resolve, reject) => {
        const out = Gio.MemoryOutputStream.new_resizable();
        out.splice_async(stream, Gio.OutputStreamSpliceFlags.CLOSE_SOURCE | Gio.OutputStreamSpliceFlags.CLOSE_TARGET,
            GLib.PRIORITY_DEFAULT, cancellable, (o, res) => {
                try {
                    o.splice_finish(res);
                    resolve(o.steal_as_bytes());
                } catch (e) {
                    reject(e);
                }
            });
    });
}

export function httpGet(url, cancellable = null) {
    return new Promise((resolve, reject) => {
        const msg = Soup.Message.new('GET', url);
        soup().send_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (s, res) => {
            try {
                const stream = s.send_finish(res);
                if (msg.get_status() !== Soup.Status.OK)
                    throw new Error(`HTTP ${msg.get_status()} for ${url}`);
                resolve({stream, length: msg.get_response_headers().get_content_length()});
            } catch (e) {
                reject(e);
            }
        });
    });
}

export async function httpJson(url, cancellable = null) {
    const {stream} = await httpGet(url, cancellable);
    const bytes = await readAll(stream, cancellable);
    return JSON.parse(new TextDecoder().decode(bytes.toArray()));
}

export function fetchManifest(cancellable = null, url = MANIFEST_URL) {
    return httpJson(url, cancellable);
}

// Download `url` to `dest`, hashing on the way; progress(done, total).
// Resolves to the hex SHA-256. file:// URLs are read with Gio (tests).
export async function download(url, dest, progress, cancellable = null, expectedSize = 0) {
    let stream, total;
    if (url.startsWith('file://')) {
        const f = Gio.File.new_for_uri(url);
        stream = f.read(cancellable);
        total = f.query_info('standard::size', 0, cancellable).get_size();
    } else {
        ({stream, length: total} = await httpGet(url, cancellable));
    }
    if (!total || total < 0)
        total = expectedSize;
    const out = Gio.File.new_for_path(dest).replace(null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, cancellable);
    const sum = new GLib.Checksum(GLib.ChecksumType.SHA256);
    let done = 0;
    try {
        for (;;) {
            const bytes = await new Promise((resolve, reject) => {
                stream.read_bytes_async(CHUNK, GLib.PRIORITY_DEFAULT, cancellable, (s, res) => {
                    try {
                        resolve(s.read_bytes_finish(res));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            if (bytes.get_size() === 0)
                break;
            sum.update(bytes.toArray());
            out.write_bytes(bytes, cancellable);
            done += bytes.get_size();
            progress?.(done, total);
        }
    } finally {
        out.close(null);
        stream.close(null);
    }
    return sum.get_string();
}

// -- archives ------------------------------------------------------------------------------

// Unpack `archive` into `dir` (zip, tar.*, …) with libgnome-autoar.
export function extract(archive, dir, progress, cancellable = null) {
    return new Promise((resolve, reject) => {
        import('gi://GnomeAutoar?version=0.1').then(({default: Autoar}) => {
            GLib.mkdir_with_parents(dir, 0o755);
            const ex = new Autoar.Extractor({
                source_file: Gio.File.new_for_path(archive),
                output_file: Gio.File.new_for_path(dir),
                output_is_dest: true,
                delete_after_extraction: false,
            });
            let total = 0;
            ex.connect('scanned', (_e, n) => {
                total = n;
            });
            ex.connect('progress', (_e, _size, files) => progress?.(files, total));
            ex.connect('conflict', (_e, _file, _new) => 2 /* AUTOAR_CONFLICT_OVERWRITE */);
            ex.connect('error', (_e, err) => reject(new Error(err.message)));
            ex.connect('cancelled', () => reject(new Error('cancelled')));
            ex.connect('completed', () => resolve());
            ex.start_async(cancellable);
        }).catch(reject);
    });
}

// -- services ---------------------------------------------------------------------------------

export function serviceText(busName, module, python, p, env = {}) {
    const vars = Object.entries({PYTHONPATH: p.pylib, ...env}).map(([k, v]) => `${k}=${v}`).join(' ');
    return `[D-BUS Service]\nName=${busName}\nExec=/usr/bin/env ${vars} ${python.exe} -m ${module} serve\n`;
}

export function writeService(busName, module, python, p, env = {}) {
    GLib.mkdir_with_parents(p.services, 0o755);
    const file = GLib.build_filenamev([p.services, `${busName}.service`]);
    GLib.file_set_contents(file, serviceText(busName, module, python, p, env));
    return file;
}

// -- installation --------------------------------------------------------------------------------

// progress({step, label, fraction}) is called often; `fraction` is for the
// whole component. Steps: download, verify, extract, service.
export class Installer {
    constructor(manifest, {base = dataDir(), progress = null} = {}) {
        this.manifest = manifest;
        this.p = paths(base);
        this.progress = progress ?? (() => {});
        this.python = systemPython();
        this.cancellable = new Gio.Cancellable();
        for (const d of [this.p.pylib, this.p.downloads, this.p.models, this.p.services])
            GLib.mkdir_with_parents(d, 0o755);
    }

    cancel() {
        this.cancellable.cancel();
    }

    _needPython() {
        const min = this.manifest.python?.min ?? '3.12';
        if (!this.python)
            throw new Error('python3-missing');
        if (!versionAtLeast(this.python.version, min))
            throw new Error(`python3-too-old:${this.python.version}`);
        if (!this.manifest.wheels?.[this.python.tag])
            throw new Error(`python3-unsupported:${this.python.version}`);
    }

    // Fetch every item of `items` into downloads/ (reusing a good copy),
    // verifying size and SHA-256. Returns the local paths.
    async _fetchAll(items, weight) {
        const total = items.reduce((s, i) => s + i.size, 0);
        let before = 0;
        const out = [];
        for (const item of items) {
            const dest = GLib.build_filenamev([this.p.downloads, item.name]);
            let ok = false;
            if (GLib.file_test(dest, GLib.FileTest.EXISTS)) {
                this.progress({step: 'verify', label: item.name, fraction: weight.start + weight.span * before / total});
                ok = await this._checksum(dest) === item.sha256;
            }
            if (!ok) {
                const sha = await download(item.url, dest, (done, _t) => {
                    this.progress({step: 'download', label: item.name, done, total: item.size,
                        fraction: weight.start + weight.span * (before + Math.min(done, item.size)) / total});
                }, this.cancellable, item.size);
                if (sha !== item.sha256)
                    throw new Error(`checksum-mismatch:${item.name}`);
            }
            before += item.size;
            out.push(dest);
        }
        return out;
    }

    _checksum(path) {
        return new Promise((resolve, reject) => {
            const f = Gio.File.new_for_path(path);
            f.load_bytes_async(this.cancellable, (file, res) => {
                try {
                    const [bytes] = file.load_bytes_finish(res);
                    resolve(GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async _unpackWheels(files, weight) {
        for (let i = 0; i < files.length; i++) {
            const name = GLib.path_get_basename(files[i]);
            this.progress({step: 'extract', label: name, fraction: weight.start + weight.span * i / files.length});
            await extract(files[i], this.p.pylib, null, this.cancellable);
            GLib.unlink(files[i]);
        }
    }

    // What to download for the speech model `id`: its archive, and the
    // VAD when it is not there yet. An older list has no `speech` section:
    // it only knows the default model.
    _modelItems(id) {
        const voice = this.manifest.voice;
        const all = voice.models ?? [];
        const model = (voice.speech ?? []).find(m => m.id === id) ??
            all.find(m => m.extract && m.dir === id);
        if (!model)
            throw new Error(`model-unknown:${id}`);
        const vad = voice.vad ?? all.find(m => !m.extract);
        const items = [model];
        if (vad && !vadPresent(this.p))
            items.push(vad);
        return items;
    }

    // Fetch and put in place the speech model `id`, between `start` and
    // `start + span` of the progress bar, then make it the choice.
    async _installModel(id, start, span) {
        const models = this._modelItems(id);
        const archives = await this._fetchAll(models, {start, span: span * 0.88});
        const unpack = start + span * 0.88;
        for (let i = 0; i < models.length; i++) {
            const item = models[i];
            if (item.extract) {
                // bzip2 is slow (about 90 s for the largest model): keep the bar moving.
                const from = unpack + span * 0.11 * i / models.length;
                this.progress({step: 'extract', label: item.name, fraction: from});
                await extract(archives[i], this.p.models, (files, total) => {
                    this.progress({step: 'extract', label: item.name,
                        fraction: from + span * 0.11 / models.length * (total ? files / total : 0)});
                }, this.cancellable);
                GLib.unlink(archives[i]);
            } else {
                const dest = Gio.File.new_for_path(GLib.build_filenamev([this.p.models, item.name]));
                Gio.File.new_for_path(archives[i]).move(dest, Gio.FileCopyFlags.OVERWRITE, this.cancellable, null);
            }
        }
        writeChoice(this.p, id);
    }

    // The engine and the speech model `id`.
    async installVoice(id = DEFAULT_MODEL) {
        this._needPython();
        const m = this.manifest;
        const wheels = m.wheels[this.python.tag].voice;
        const files = await this._fetchAll(wheels, {start: 0, span: 0.08});
        await this._unpackWheels(files, {start: 0.08, span: 0.04});
        await this._installModel(id, 0.12, 0.87);
        this.progress({step: 'service', label: m.voice.bus_name, fraction: 0.99});
        writeService(m.voice.bus_name, m.voice.module, this.python, this.p, {VOICE_HOLD_MODELS: this.p.models});
        this.progress({step: 'done', label: '', fraction: 1});
    }

    // Another speech model for an engine that is already installed.
    async installModel(id) {
        await this._installModel(id, 0, 1);
        this.progress({step: 'done', label: '', fraction: 1});
    }
}

// Ask the session bus to read its service files again, then say whether
// `busName` can be started by a method call. dbus-broker and dbus-daemon both
// answer ReloadConfig; when the name is activatable no logout is needed.
export function activatable(busName) {
    const call = (method, type) => new Promise((resolve, reject) => {
        Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
            method, null, type ? new GLib.VariantType(type) : null, Gio.DBusCallFlags.NONE, 5000, null,
            (conn, res) => {
                try {
                    resolve(conn.call_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
    });
    return call('ReloadConfig', null).catch(() => null)
        .then(() => call('ListActivatableNames', '(as)'))
        .then(v => v.deepUnpack()[0].includes(busName))
        .catch(() => false);
}

// Log out through gnome-session (the engines and the extension start fresh).
export function logout() {
    Gio.DBus.session.call('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager',
        'Logout', new GLib.Variant('(u)', [0]), null, Gio.DBusCallFlags.NONE, -1, null, null);
}

export function formatSize(bytes) {
    if (bytes >= 1e9)
        return `${(bytes / 1e9).toFixed(1)} GB`;
    if (bytes >= 1e6)
        return `${Math.round(bytes / 1e6)} MB`;
    return `${Math.round(bytes / 1e3)} kB`;
}
