// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {BUS_NAME, OBJECT_PATH, INTERFACE} from '../engine.js';
import {lastLine} from './installCommand.js';

// Run the installed engine's `setup --commands` from the preferences, on a
// click: it downloads the local language model (and llama.cpp). Used by the
// Commands page and by the Translation group of the Modes page.
//
// `onLine(text)` gets the last line printed so far. Returns {done, stop}:
// `done` resolves to {ok, tail} when the process ends (or could not start),
// `stop()` ends it (the preferences window is closing).
export function runInstaller(argv, onLine) {
    let proc;
    try {
        proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
    } catch (e) {
        return {done: Promise.resolve({ok: false, tail: e.message}), stop() {}};
    }
    let out = '';
    let stopped = false;
    const stream = proc.get_stdout_pipe();
    const decoder = new TextDecoder();
    const read = () => {
        stream.read_bytes_async(4096, GLib.PRIORITY_DEFAULT, null, (s, res) => {
            let bytes;
            try {
                bytes = s.read_bytes_finish(res);
            } catch {
                return;
            }
            if (bytes.get_size() === 0)
                return;
            // Keep the tail only: a download prints its progress for minutes.
            out = (out + decoder.decode(bytes.toArray())).slice(-4000);
            if (!stopped)
                onLine(lastLine(out));
            read();
        });
    };
    read();
    const done = new Promise(resolve => {
        proc.wait_async(null, (p, res) => {
            try {
                p.wait_finish(res);
            } catch {
                // fall through: not successful
            }
            resolve({ok: !stopped && p.get_if_exited() && p.get_exit_status() === 0, tail: lastLine(out), stopped});
        });
    });
    return {
        done,
        stop() {
            stopped = true;
            proc.force_exit();
        },
    };
}

// Whether the local language model is installed, asked to the speech engine
// (which starts for it). Resolves to true, false, or null when the engine
// could not say (not installed, or an engine older than this question).
export function languageModelInstalled() {
    return new Promise(resolve => {
        try {
            Gio.DBus.session.call(BUS_NAME, OBJECT_PATH, INTERFACE, 'Status', null,
                new GLib.VariantType('(a{sv})'), Gio.DBusCallFlags.NONE, 15000, null,
                (conn, res) => {
                    try {
                        const [dict] = conn.call_finish(res).deepUnpack();
                        resolve(dict.llm ? dict.llm.deepUnpack() === true : null);
                    } catch {
                        resolve(null);
                    }
                });
        } catch {
            resolve(null);
        }
    });
}
