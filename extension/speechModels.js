// SPDX-License-Identifier: GPL-2.0-or-later

// The speech models the Installation page offers, and which one the engine
// uses (the same rule as models.asr_name() in the engine). Pure, unit-tested.
//
// The numbers come from the engine's bench of 2026-11-11 (i7-8565U, four
// threads): download size of the archive, memory held while dictating, and
// how many words are wrong on spontaneous French (meetings).

export const ULTRA = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8';
export const LIGHT = 'sherpa-onnx-nemo-fast-conformer-transducer-en-de-es-fr-14288-int8';
export const LIGHT_10 = 'sherpa-onnx-nemo-fast-conformer-transducer-be-de-en-es-fr-hr-it-pl-ru-uk-20k-int8';
const V3 = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';

export const DEFAULT_MODEL = ULTRA;
// What can be chosen, in the order shown.
export const SPEECH_MODELS = [
    {id: ULTRA, key: 'ultra', download: 487_134_290, memoryMb: 1100},
    {id: LIGHT, key: 'light', download: 106_902_947, memoryMb: 550},
    {id: LIGHT_10, key: 'light-10', download: 106_546_673, memoryMb: 550},
];
// Every model the engine can read, in the order it prefers them when none
// was chosen: v3 is no longer offered, an old install may still have it.
export const KNOWN = [ULTRA, V3, LIGHT, LIGHT_10];
// A model is installed when its folder holds these.
export const MODEL_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'];
// The engine's own packages, downloaded with the first model (wheels).
export const ENGINE_DOWNLOAD = 33_000_000;

export function isOffered(id) {
    return SPEECH_MODELS.some(m => m.id === id);
}

// The model the engine uses: the chosen one when it is installed, else the
// first installed one, else '' (nothing to dictate with).
export function modelInUse(installed, chosen) {
    if (chosen && installed.includes(chosen))
        return chosen;
    return KNOWN.find(id => installed.includes(id)) ?? '';
}

// The model to show as selected when the page opens.
export function initialSelection(installed, chosen) {
    const used = modelInUse(installed, chosen);
    if (isOffered(used))
        return used;
    return isOffered(chosen) ? chosen : DEFAULT_MODEL;
}

// What a click on a model means: 'none' (already in use), 'use' (installed:
// only the choice changes), 'download' (to fetch first), or 'select' (the
// engine is not installed yet: the choice is for the Install button).
export function actionFor(id, {installed, chosen, engine}) {
    if (!engine)
        return 'select';
    if (modelInUse(installed, chosen) === id)
        return 'none';
    return installed.includes(id) ? 'use' : 'download';
}

// Installed models that can be deleted: all but the one in use.
export function removable(installed, chosen) {
    const used = modelInUse(installed, chosen);
    return installed.filter(id => id !== used);
}

// Bytes a first installation downloads with `id`.
export function firstDownload(id) {
    const m = SPEECH_MODELS.find(s => s.id === id) ?? SPEECH_MODELS[0];
    return ENGINE_DOWNLOAD + m.download;
}
