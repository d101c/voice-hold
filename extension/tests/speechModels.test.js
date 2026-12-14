// SPDX-License-Identifier: GPL-2.0-or-later
// Run: gjs -m extension/tests/speechModels.test.js
import {ULTRA, LIGHT, LIGHT_10, DEFAULT_MODEL, SPEECH_MODELS, KNOWN, isOffered, modelInUse,
    initialSelection, actionFor, removable, firstDownload} from '../speechModels.js';

let failures = 0;
function test(name, fn) {
    try {
        fn();
        print(`PASS ${name}`);
    } catch (e) {
        failures++;
        print(`FAIL ${name}: ${e.message}`);
    }
}
function eq(a, b, msg) {
    if (JSON.stringify(a) !== JSON.stringify(b))
        throw new Error(`${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
}
const V3 = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';

test('three models are offered, the default first', () => {
    eq(SPEECH_MODELS.map(m => m.key), ['ultra', 'light', 'light-10'], 'keys');
    eq(SPEECH_MODELS[0].id, DEFAULT_MODEL, 'default first');
    eq(SPEECH_MODELS.every(m => KNOWN.includes(m.id)), true, 'all known to the engine');
    eq(isOffered(V3), false, 'v3 is no longer offered');
    eq(SPEECH_MODELS[1].download < SPEECH_MODELS[0].download / 4, true, 'the light one is light');
});

test('the model in use: the choice when installed, else the first installed', () => {
    eq(modelInUse([], ''), '', 'nothing installed');
    eq(modelInUse([ULTRA], ''), ULTRA, 'one model');
    eq(modelInUse([ULTRA, LIGHT], LIGHT), LIGHT, 'the choice');
    eq(modelInUse([ULTRA], LIGHT), ULTRA, 'a choice not downloaded yet');
    eq(modelInUse([LIGHT_10, LIGHT], ''), LIGHT, 'no choice: the engine order');
    eq(modelInUse([V3], ''), V3, 'an old install');
    eq(modelInUse([LIGHT, V3], ''), V3, 'v3 before the light ones, as in the engine');
});

test('the selection shown when the page opens', () => {
    eq(initialSelection([], ''), DEFAULT_MODEL, 'fresh: the default');
    eq(initialSelection([], LIGHT), LIGHT, 'chosen before installing');
    eq(initialSelection([LIGHT], ''), LIGHT, 'what is used');
    eq(initialSelection([V3], ''), DEFAULT_MODEL, 'an old model: the default is proposed');
    eq(initialSelection([ULTRA], 'nonsense'), ULTRA, 'an unknown choice');
});

test('what a click on a model does', () => {
    const s = {installed: [ULTRA], chosen: '', engine: true};
    eq(actionFor(ULTRA, s), 'none', 'already in use');
    eq(actionFor(LIGHT, s), 'download', 'to fetch');
    eq(actionFor(LIGHT, {installed: [ULTRA, LIGHT], chosen: '', engine: true}), 'use', 'installed');
    eq(actionFor(LIGHT, {installed: [], chosen: '', engine: false}), 'select', 'before the engine is there');
});

test('every installed model but the one in use can be removed', () => {
    eq(removable([ULTRA, LIGHT], LIGHT), [ULTRA], 'the other one');
    eq(removable([ULTRA], ''), [], 'never the last');
    eq(removable([ULTRA, V3, LIGHT_10], ''), [V3, LIGHT_10], 'old and unused');
});

test('a first installation with the light model is a quarter of the default', () => {
    eq(firstDownload(LIGHT) < 150e6, true, 'light');
    eq(firstDownload(ULTRA) > 500e6, true, 'default');
    eq(firstDownload('unknown'), firstDownload(ULTRA), 'unknown: the default');
});

if (failures)
    imports.system.exit(1);
print('all passed');
