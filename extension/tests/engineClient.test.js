// SPDX-License-Identifier: GPL-2.0-or-later
// Run: gjs -m extension/tests/engineClient.test.js
//
// The methods the rest of the extension calls on the engine's client must
// exist: `rewrite` was once deleted with the code around it, and every mode
// that rewrites lost the dictation without a word.
import {EngineClient} from '../engine.js';

let failures = 0;
for (const name of ['start', 'stop', 'cancel', 'rewrite', 'load', 'destroy']) {
    if (typeof EngineClient.prototype[name] === 'function') {
        print(`PASS EngineClient.${name} exists`);
    } else {
        failures++;
        print(`FAIL EngineClient.${name} is missing`);
    }
}
// Without a proxy (engine not installed) a rewrite gives '' instead of throwing.
const orphan = Object.create(EngineClient.prototype);
orphan._proxy = null;
const out = await orphan.rewrite('text', 'instruction');
if (out === '') {
    print("PASS rewrite without an engine resolves to ''");
} else {
    failures++;
    print(`FAIL rewrite without an engine gave ${JSON.stringify(out)}`);
}
if (failures)
    imports.system.exit(1);
print('all passed');
