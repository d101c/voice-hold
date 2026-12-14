// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import * as Setup from './setup.js';
import {SPEECH_MODELS, initialSelection, actionFor, firstDownload} from './speechModels.js';

// The "Installation" page of the preferences: the speech model to choose
// (before installing, and to change afterwards), then three numbered steps:
// an Install button with its progress bar, the gesture, and a field to try
// the dictation in. A banner says what is left. Used by Voice Hold.
//
// components: 'voice' is the only one; the page stays written per component.

export function buildSetupPage(window, gettext, {components = ['voice'], title = null, shortcut = null, accelerator = null, picture = null} = {}) {
    const _ = gettext;
    const page = new Adw.PreferencesPage({title: title ?? _('Installation'), icon_name: 'system-software-install-symbolic'});
    const state = {manifest: null, detect: null, busy: null, changed: false, installer: null, needLogout: false, model: ''};

    // -- banner ---------------------------------------------------------------
    const banner = new Adw.Banner({revealed: true, title: _('Checking what is installed…')});
    const bannerGroup = new Adw.PreferencesGroup();
    bannerGroup.add(banner);
    page.add(bannerGroup);

    // -- the speech model ---------------------------------------------------------
    // Nothing is downloaded before a click: Install fetches the model chosen
    // here; later, another one can be fetched, used or removed.
    const modelGroup = new Adw.PreferencesGroup({
        title: _('Choose your speech model'),
        description: _('The model listens and writes, on this computer only. Choose before you install; you can change it later, here.'),
    });
    page.add(modelGroup);
    const modelTexts = {
        'ultra': [_('Parakeet Ultra (recommended)'),
            _('25 European languages. The most accurate, also when you speak freely: about one word in ten wrong on spontaneous French in our tests.')],
        'light': [_('FastConformer, 4 languages'),
            _('English, German, Spanish and French. For a small or older computer: about three times faster. More mistakes when you speak freely (about one word in four in the same tests).')],
        'light-10': [_('FastConformer, 10 languages'),
            _('Those four and Belarusian, Croatian, Italian, Polish, Russian and Ukrainian. As light as the 4-language model, a little less accurate (about one word in three).')],
    };
    const modelRows = new Map();
    let firstCheck = null;
    let settingChecks = false;
    for (const m of SPEECH_MODELS) {
        const [title, what] = modelTexts[m.key];
        const facts = _('%s to download, about %s of memory while you dictate.')
            .format(Setup.formatSize(m.download), Setup.formatSize(m.memoryMb * 1e6));
        const check = new Gtk.CheckButton({valign: Gtk.Align.CENTER});
        if (firstCheck)
            check.set_group(firstCheck);
        else
            firstCheck = check;
        const row = new Adw.ActionRow({title, subtitle: `${what}\n${facts}`, activatable_widget: check});
        row.add_prefix(check);
        const status = new Gtk.Label({valign: Gtk.Align.CENTER, visible: false});
        status.add_css_class('caption');
        const download = new Gtk.Button({label: _('Download and use'), valign: Gtk.Align.CENTER, visible: false});
        download.add_css_class('suggested-action');
        const remove = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER, visible: false,
            tooltip_text: _('Delete this model from the computer')});
        remove.add_css_class('flat');
        row.add_suffix(status);
        row.add_suffix(download);
        row.add_suffix(remove);
        modelGroup.add(row);
        modelRows.set(m.id, {row, check, status, download, remove, what, facts});
        check.connect('toggled', () => {
            if (!settingChecks && check.active)
                pickModel(m.id);
        });
        download.connect('clicked', () => downloadModel(m.id));
        remove.connect('clicked', () => {
            try {
                Setup.removeModel(Setup.paths(), m.id);
            } catch (e) {
                logError(e, 'voice-hold: removing a speech model');
            }
            load();
        });
    }
    const modelBar = new Gtk.ProgressBar({show_text: true, hexpand: true, valign: Gtk.Align.CENTER});
    const modelCancel = new Gtk.Button({icon_name: 'process-stop-symbolic', valign: Gtk.Align.CENTER, tooltip_text: _('Cancel')});
    modelCancel.add_css_class('flat');
    const modelProgress = new Gtk.Box({spacing: 8, visible: false, margin_top: 8, margin_start: 12, margin_end: 12});
    modelProgress.append(modelBar);
    modelProgress.append(modelCancel);
    modelGroup.add(modelProgress);
    modelCancel.connect('clicked', () => state.installer?.cancel());

    // -- three steps -----------------------------------------------------------
    // 1 install (the only click), 2 the gesture, 3 a field to try it in.
    const group = new Adw.PreferencesGroup({
        title: _('Three steps and you are dictating'),
        description: _('The speech engine is downloaded and unpacked into your home folder by this window: no terminal, no administrator password. Afterwards nothing leaves this computer.'),
    });
    page.add(group);

    const badge = n => {
        const l = new Gtk.Label({label: String(n), width_request: 32, height_request: 32, valign: Gtk.Align.CENTER});
        l.add_css_class('title-3');
        l.add_css_class('numeric');
        return l;
    };

    const rows = {};
    const labels = {
        voice: {title: _('Install the speech engine'), what: _('Listens and transcribes offline: Python engine and models.')},
    };
    for (const key of components) {
        const row = new Adw.ActionRow({title: labels[key].title, subtitle: _('Checking…')});
        row.add_prefix(badge(1));
        const button = new Gtk.Button({label: _('Install'), valign: Gtk.Align.CENTER, sensitive: false});
        button.add_css_class('suggested-action');
        button.add_css_class('pill');
        const cancel = new Gtk.Button({icon_name: 'process-stop-symbolic', valign: Gtk.Align.CENTER, visible: false, tooltip_text: _('Cancel')});
        const done = new Gtk.Image({icon_name: 'emblem-ok-symbolic', visible: false, valign: Gtk.Align.CENTER});
        done.add_css_class('success');
        row.add_suffix(done);
        row.add_suffix(cancel);
        row.add_suffix(button);
        group.add(row);
        const bar = new Gtk.ProgressBar({show_text: true, visible: false, margin_start: 12, margin_end: 12, margin_bottom: 8});
        group.add(bar);
        rows[key] = {row, button, cancel, done, bar};
        button.connect('clicked', () => install(key));
        cancel.connect('clicked', () => state.installer?.cancel());
    }

    const gestureRow = new Adw.ActionRow({
        title: shortcut ? _('Hold %s and speak').format(shortcut) : _('Hold the shortcut and speak'),
        subtitle: _('Release to stop. Or tap once to start and once more to stop.'),
    });
    gestureRow.add_prefix(badge(2));
    if (accelerator) {
        // Keycaps: libadwaita's label from 1.8, GTK's before.
        const keys = Adw.ShortcutLabel
            ? new Adw.ShortcutLabel({accelerator, valign: Gtk.Align.CENTER})
            : new Gtk.ShortcutLabel({accelerator, valign: Gtk.Align.CENTER});
        gestureRow.add_suffix(keys);
    }
    group.add(gestureRow);

    const tryRow = new Adw.EntryRow({title: _('Try it here: click, hold the shortcut, say a sentence'), sensitive: false});
    tryRow.add_prefix(badge(3));
    group.add(tryRow);
    // The first sentence that lands in the field: say that this is all,
    // and where it works. Once per window.
    let tried = false;
    tryRow.connect('changed', () => {
        if (tried || tryRow.get_text().trim().split(/\s+/).length < 2)
            return;
        tried = true;
        banner.title = _('That is all there is to it. It works the same wherever you write: click there, hold the shortcut, speak.');
        banner.button_label = null;
    });

    if (picture) {
        const shot = Gtk.Picture.new_for_filename(picture);
        shot.set_can_shrink(true);
        shot.set_content_fit?.(Gtk.ContentFit.CONTAIN);
        shot.add_css_class('card');
        shot.set_margin_top(18);
        shot.set_size_request(-1, 120);
        const shotGroup = new Adw.PreferencesGroup({description: _('While you dictate, a small pill floats at the bottom of the screen with the microphone level and the words.')});
        shotGroup.add(shot);
        page.add(shotGroup);
    }

    // -- helpers ----------------------------------------------------------------
    const sizeOf = key => {
        const m = state.manifest;
        const tag = state.detect?.python?.tag;
        if (!m || !tag || !m.wheels?.[tag])
            return 0;
        if (key === 'voice') {
            const model = (m.voice.speech ?? []).find(x => x.id === state.model);
            if (model)
                return m.wheels[tag].voice.reduce((s, i) => s + i.size, 0) + model.size;
        }
        return 0;
    };

    // The model rows: which one is selected, in use, installed; what its
    // buttons offer.
    const refreshModels = () => {
        const v = state.detect?.voice;
        const installed = v?.installed ?? [];
        const chosen = v?.chosen ?? '';
        const engine = !!v && v.service !== 'missing';
        if (!state.model)
            state.model = initialSelection(installed, chosen);
        settingChecks = true;
        for (const [id, r] of modelRows) {
            r.check.active = state.model === id;
            const used = v?.inUse === id;
            const there = installed.includes(id);
            r.status.label = used ? _('In use') : _('Installed');
            r.status.visible = used || there;
            if (used)
                r.status.add_css_class('success');
            else
                r.status.remove_css_class('success');
            const action = actionFor(id, {installed, chosen, engine});
            r.download.visible = state.model === id && action === 'download' && state.busy !== 'model';
            r.download.sensitive = !state.busy;
            r.remove.visible = there && !used && !state.busy;
            r.check.sensitive = !state.busy;
        }
        settingChecks = false;
    };

    // A click on a model: remembered for Install; or, with the engine
    // there, used at once when it is installed (else its row offers the
    // download).
    const pickModel = id => {
        state.model = id;
        const v = state.detect?.voice;
        const action = actionFor(id, {
            installed: v?.installed ?? [], chosen: v?.chosen ?? '', engine: !!v && v.service !== 'missing',
        });
        if (action === 'use') {
            Setup.writeChoice(Setup.paths(), id);
            state.switched = true;
            load();
            return;
        }
        refreshRows();
    };

    const describe = key => {
        const d = state.detect;
        if (!d)
            return [_('Checking…'), false];
        if (key === 'voice') {
            if (d.voice.service === 'external')
                return [_('Installed another way (pipx or a venv): nothing to do'), true];
            if (d.voice.service === 'assistant' && d.voice.models)
                return [_('Installed'), true];
            if (d.voice.service === 'assistant')
                return [_('Engine present, models missing'), false];
            // The exact size once the list is fetched, else what we know
            // of the model chosen above.
            const size = sizeOf('voice') || firstDownload(state.model);
            return [labels.voice.what + ' ' + _('(%s)').format(Setup.formatSize(size)), false];
        }
        return ['', false];
    };

    const refreshRows = () => {
        refreshModels();
        for (const key of components) {
            const r = rows[key];
            if (state.busy === key)
                continue;
            const [text, ok] = describe(key);
            r.row.set_subtitle(text);
            r.row.remove_css_class('error');
            r.done.visible = ok;
            r.button.visible = !ok;
            r.button.label = _('Install');
            r.button.sensitive = !state.busy && !!state.detect?.python;
            r.cancel.visible = false;
            r.bar.visible = false;
        }
        const d = state.detect;
        const left = components.filter(k => !describe(k)[1]);
        if (!d) {
            banner.title = _('Checking what is installed…');
            banner.button_label = null;
        } else if (!d.python) {
            banner.title = _('Python 3 was not found on this computer (it comes with GNOME on every distribution).');
            banner.button_label = null;
        } else if (state.manifest && (!Setup.versionAtLeast(d.python.version, state.manifest.python?.min ?? '3.12') || !state.manifest.wheels?.[d.python.tag])) {
            banner.title = _('Your Python is %s; the engines need %s or newer.').format(d.python.version, state.manifest.python?.min ?? '3.12');
            banner.button_label = null;
        } else if (state.busy) {
            banner.title = _('Installing… keep this window open.');
            banner.button_label = null;
        } else if (left.length) {
            banner.title = _('Choose a speech model, then press Install below.');
            banner.button_label = null;
        } else if (state.needLogout) {
            banner.title = _('Installed. Log out and back in once so that GNOME sees the speech engine.');
            banner.button_label = _('Log out now');
        } else if (state.switched) {
            banner.title = _('Model changed: it is used from your next dictation.');
            banner.button_label = null;
        } else if (shortcut) {
            banner.title = _('Ready: hold %s and speak. Try it in the field below.').format(shortcut);
            banner.button_label = null;
        } else {
            banner.title = _('Everything is installed.');
            banner.button_label = null;
        }
        const ready = !!d && !left.length && !state.needLogout;
        tryRow.sensitive = ready;
        // Ready: the cursor waits in the field, so that the shortcut can be
        // tried at once.
        if (ready && !state.focused) {
            state.focused = true;
            tryRow.grab_focus();
        }
    };

    banner.connect('button-clicked', () => Setup.logout());

    // No network here: what is installed is read from the disk. The manifest
    // is only fetched when Install is clicked.
    const load = () => {
        state.detect = Setup.detect(state.manifest);
        refreshRows();
    };

    const errorText = e => {
        const msg = String(e?.message ?? e);
        const texts = {
            'python3-missing': _('Python 3 not found'),
            'cancelled': _('Cancelled'),
        };
        let text = texts[msg];
        if (!text && (e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED) || /cancell?ed/i.test(msg)))
            text = _('Cancelled');
        if (!text && msg.startsWith('checksum-mismatch'))
            text = _('A downloaded file is corrupt (%s). Try again.').format(msg.split(':')[1]);
        if (!text && msg.startsWith('python3-'))
            text = _('Unsupported Python (%s)').format(msg.split(':')[1]);
        if (!text && msg.startsWith('model-unknown'))
            text = _('This model is not in the installation list. Update Voice Hold and try again.');
        return text ?? _('Failed: %s').format(msg);
    };

    const fail = (key, e) => {
        const r = rows[key];
        r.row.set_subtitle(errorText(e));
        r.row.add_css_class('error');
        r.button.label = _('Try again');
    };

    const install = async key => {
        if (state.busy)
            return;
        state.busy = key;
        const r = rows[key];
        r.button.sensitive = false;
        r.cancel.visible = true;
        r.bar.visible = true;
        r.bar.fraction = 0;
        r.bar.text = _('Starting…');
        for (const k of components)
            rows[k].button.sensitive = false;
        refreshRows();
        const progress = ev => {
            const names = {download: _('Downloading'), verify: _('Checking'), extract: _('Unpacking'), service: _('Registering'), done: _('Done')};
            r.bar.fraction = Math.max(0, Math.min(1, ev.fraction ?? 0));
            const detail = ev.total ? ` ${Setup.formatSize(ev.done)} / ${Setup.formatSize(ev.total)}` : '';
            r.bar.text = `${names[ev.step] ?? ev.step} ${ev.label}${detail}`;
        };
        try {
            if (!state.manifest) {
                try {
                    state.manifest = await Setup.fetchManifest();
                } catch (e) {
                    throw new Error(_('Could not fetch the installation list (offline?): %s').format(e.message));
                }
                state.detect = Setup.detect(state.manifest);
                const min = state.manifest.python?.min ?? '3.12';
                if (!state.detect.python || !Setup.versionAtLeast(state.detect.python.version, min) || !state.manifest.wheels?.[state.detect.python.tag])
                    throw new Error(_('Your Python is %s; the engines need %s or newer.').format(state.detect.python?.version ?? '?', min));
            }
            const installer = new Setup.Installer(state.manifest, {progress});
            state.installer = installer;
            if (key === 'voice')
                await installer.installVoice(state.model);
            state.changed = true;
            // Normally the session bus sees the new service at once; only an
            // unusual bus needs a new session.
            state.needLogout = !await Setup.activatable(state.manifest.voice?.bus_name ?? 'org.griffit.VoiceHold');
            r.bar.fraction = 1;
            r.bar.text = _('Done');
            state.detect = Setup.detect(state.manifest);
            r.row.set_subtitle(describe(key)[0]);
        } catch (e) {
            fail(key, e);
        } finally {
            state.busy = null;
            state.installer = null;
            const [, ok] = describe(key);
            r.cancel.visible = false;
            r.bar.visible = !ok && r.bar.fraction > 0 && r.bar.fraction < 1;
            refreshRows();
            if (!ok && r.row.has_css_class('error')) {
                r.button.label = _('Try again');
                r.button.sensitive = true;
                r.button.visible = true;
            }
        }
    };

    // Another model for an engine that is there: fetched, checked, unpacked,
    // then used from the next dictation.
    const downloadModel = async id => {
        if (state.busy)
            return;
        state.busy = 'model';
        const r = modelRows.get(id);
        r.row.remove_css_class('error');
        r.row.set_subtitle(`${r.what}\n${r.facts}`);
        modelProgress.visible = true;
        modelBar.fraction = 0;
        modelBar.text = _('Starting…');
        refreshRows();
        const names = {download: _('Downloading'), verify: _('Checking'), extract: _('Unpacking'), done: _('Done')};
        const progress = ev => {
            modelBar.fraction = Math.max(0, Math.min(1, ev.fraction ?? 0));
            const detail = ev.total ? ` ${Setup.formatSize(ev.done)} / ${Setup.formatSize(ev.total)}` : '';
            modelBar.text = `${names[ev.step] ?? ev.step}${detail}`;
        };
        let error = null;
        try {
            if (!state.manifest) {
                try {
                    state.manifest = await Setup.fetchManifest();
                } catch (e) {
                    throw new Error(_('Could not fetch the installation list (offline?): %s').format(e.message));
                }
            }
            const installer = new Setup.Installer(state.manifest, {progress});
            state.installer = installer;
            await installer.installModel(id);
            state.switched = true;
        } catch (e) {
            error = e;
        } finally {
            state.busy = null;
            state.installer = null;
            modelProgress.visible = false;
            load();
            if (error) {
                r.row.set_subtitle(`${errorText(error)}\n${r.facts}`);
                r.row.add_css_class('error');
            }
        }
    };

    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        load();
        return GLib.SOURCE_REMOVE;
    });
    return page;
}
