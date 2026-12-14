// SPDX-License-Identifier: GPL-2.0-or-later

// Run: gjs -m extension/tests/installRun.test.js
import GLib from 'gi://GLib';

import {runInstaller} from '../commands/installRun.js';

let failures = 0;
function check(cond, msg) {
    if (!cond) {
        failures++;
        print(`FAIL ${msg}`);
    }
}

const loop = new GLib.MainLoop(null, false);

async function main() {
    const lines = [];
    const good = await runInstaller(['sh', '-c', 'printf "10 %%\\r"; sleep 0.2; printf "100 %%\\ndone\\n"'],
        l => lines.push(l)).done;
    check(good.ok === true, 'a command that ends well is ok');
    check(good.tail === 'done', `its last line is kept (${good.tail})`);
    check(lines.includes('10 %'), `progress lines are passed on (${lines.join('|')})`);

    const bad = await runInstaller(['sh', '-c', 'echo "no network"; exit 3'], () => {}).done;
    check(bad.ok === false, 'a command that fails is not ok');
    check(bad.tail === 'no network', 'with what it said');

    const none = await runInstaller(['/nonexistent/voice-hold-engine'], () => {}).done;
    check(none.ok === false && !!none.tail, 'a command that cannot start is not ok, with the reason');

    const after = [];
    const run = runInstaller(['sh', '-c', 'echo a; sleep 5; echo b'], l => after.push(l));
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
        run.stop();
        return GLib.SOURCE_REMOVE;
    });
    const stopped = await run.done;
    check(stopped.ok === false, 'a stopped command is not ok');
    check(!after.includes('b'), 'and says nothing more');
}

main().catch(e => {
    failures++;
    print(`FAIL ${e.message}`);
}).finally(() => loop.quit());
loop.run();

if (failures)
    imports.system.exit(1);
print('all passed');
