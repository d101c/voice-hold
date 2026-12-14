// SPDX-License-Identifier: GPL-2.0-or-later

// Run: gjs -m extension/tests/modes.test.js
import {categoryOf, cleanupMode, instructionFor, MODES, LANGUAGES, TRANSLATE_STYLES,
    languageName, languageLabel, translateInstruction, withTranslation, rewriteModel,
    TRANSLATE_MODELS} from '../modes.js';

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
function eq(got, want, msg) {
    if (got !== want)
        throw new Error(`${msg}: got ${got}, want ${want}`);
}

test('applications by their class', () => {
    eq(categoryOf('thunderbird'), 'email', 'thunderbird');
    eq(categoryOf('org.gnome.Geary'), 'email', 'geary');
    eq(categoryOf('Slack'), 'chat', 'slack');
    eq(categoryOf('discord'), 'chat', 'discord');
    eq(categoryOf('code'), 'code', 'vs code');
    eq(categoryOf('org.gnome.TextEditor'), 'other', 'text editor');
});

test('web mail and chat by the window title', () => {
    eq(categoryOf('firefox', 'Boîte de réception (3) - julien@example.org - Gmail — Mozilla Firefox'), 'email', 'gmail');
    eq(categoryOf('google-chrome', 'Slack | general | Team'), 'chat', 'slack web');
    eq(categoryOf('firefox', 'Wikipedia — Mozilla Firefox'), 'other', 'other page');
    eq(categoryOf(null, null), 'other', 'nothing');
});

test('instructions', () => {
    eq(instructionFor('as-said'), '', 'as said');
    eq(instructionFor('unknown'), '', 'unknown');
    eq(instructionFor('custom', '  Translate into English.  '), 'Translate into English.', 'custom');
    eq(instructionFor('custom', ''), '', 'empty custom');
    for (const m of ['message', 'email', 'notes'])
        eq(instructionFor(m).length > 40, true, m);
    eq(MODES[0], 'as-said', 'first mode');
});

test('the clean-up level falls back to the rules when the cloud is not usable', () => {
    const settings = values => ({
        get_string: k => values[k] ?? '',
        get_boolean: k => !!values[k],
    });
    eq(cleanupMode(settings({'cleanup-model': 'rules'})), 'rules', 'default');
    eq(cleanupMode(settings({'cleanup-model': 'rules', polish: true})), 'local', 'the old switch');
    eq(cleanupMode(settings({'cleanup-model': 'local'})), 'local', 'local');
    eq(cleanupMode(settings({'cleanup-model': 'cloud'})), 'rules', 'cloud switched off');
    eq(cleanupMode(settings({'cleanup-model': 'cloud', 'cloud-enabled': true, 'cloud-provider': 'openai'})), 'rules', 'another provider');
    eq(cleanupMode(settings({'cleanup-model': 'cloud', 'cloud-enabled': true, 'cloud-provider': 'anthropic'})), 'cloud', 'cloud');
});

test('translation: an instruction per language and wording', () => {
    const native = translateInstruction('en');
    eq(/native English speaker/.test(native), true, 'native wording names the language');
    eq(/word-for-word/.test(native), true, 'not literal');
    const faithful = translateInstruction('de', 'faithful');
    eq(/Translate this text into German/.test(faithful), true, 'faithful names the language');
    eq(/Stay close/.test(faithful), true, 'close to what was said');
    eq(translateInstruction('xx'), '', 'unknown language');
    eq(/already in English/.test(native), true, 'a text already in the language is only fixed');
});

test('translation: alone, or after a mode', () => {
    eq(withTranslation('', 'en'), translateInstruction('en'), 'alone');
    const both = withTranslation(instructionFor('email'), 'fr', 'faithful');
    eq(both.startsWith(instructionFor('email')), true, 'the mode first');
    eq(both.endsWith(translateInstruction('fr', 'faithful')), true, 'then the translation');
    eq(withTranslation('Make notes.', 'xx'), 'Make notes.', 'unknown language: the mode alone');
});

test('translation: the languages have a code, a name for the model and a label', () => {
    eq(LANGUAGES[0][0], 'en', 'English first');
    eq(new Set(LANGUAGES.map(l => l[0])).size, LANGUAGES.length, 'codes are unique');
    eq(LANGUAGES.every(l => l.length === 3 && l.every(x => x)), true, 'complete');
    eq(languageName('fr'), 'French', 'name');
    eq(languageLabel('fr'), 'Français', 'label');
    eq(languageLabel('xx'), 'xx', 'unknown: the code');
    eq(TRANSLATE_STYLES[0], 'native', 'default wording');
});

test('a translation has its own choice of model', () => {
    const cloud = {provider: 'anthropic', model: 'm'};
    eq(TRANSLATE_MODELS[0], 'local', 'local first');
    eq(rewriteModel(true, 'local', cloud), null, 'local although the cloud model is on');
    eq(rewriteModel(true, 'cloud', cloud), cloud, 'cloud when asked and there');
    eq(rewriteModel(true, 'cloud', null), null, 'cloud asked, none: local');
    eq(rewriteModel(false, 'local', cloud), cloud, 'a mode without translation follows the cloud switch');
    eq(rewriteModel(false, 'local', null), null, 'no cloud: local');
});

if (failures)
    imports.system.exit(1);
print('all passed');
