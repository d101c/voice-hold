// SPDX-License-Identifier: GPL-2.0-or-later

// Dictation modes: how the text of a dictation is shaped before it is
// written, chosen by the kind of application it goes to. "As said" writes
// the words as they come, block by block; the other modes wait for the end
// of the dictation and have a language model rewrite the whole text (the
// cloud one when switched on, else the local one). Pure, unit-tested.

export const MODES = ['as-said', 'message', 'email', 'notes', 'custom'];
export const CATEGORIES = ['email', 'chat', 'code', 'other'];

const APPS = {
    email: ['thunderbird', 'org.mozilla.thunderbird', 'evolution', 'org.gnome.evolution', 'geary',
        'org.gnome.geary', 'mailspring', 'betterbird', 'eu.betterbird.betterbird', 'kmail', 'claws-mail'],
    chat: ['slack', 'com.slack.slack', 'discord', 'com.discordapp.discord', 'telegram', 'telegramdesktop',
        'org.telegram.desktop', 'signal', 'org.signal.signal', 'element', 'im.riot.riot', 'whatsapp',
        'whatsapp-for-linux', 'teams', 'teams-for-linux', 'fractal', 'org.gnome.fractal', 'zapzap', 'beeper',
        'polari', 'org.gnome.polari', 'chatterino'],
    code: ['code', 'code-oss', 'codium', 'vscodium', 'com.visualstudio.code', 'zed', 'dev.zed.zed',
        'cursor', 'org.gnome.builder', 'jetbrains-idea', 'jetbrains-pycharm', 'jetbrains-webstorm',
        'jetbrains-clion', 'jetbrains-goland', 'jetbrains-rider', 'sublime_text', 'emacs', 'kate',
        'gnome-terminal-server', 'org.gnome.ptyxis', 'kitty', 'alacritty', 'org.wezfurlong.wezterm',
        'com.mitchellh.ghostty', 'foot', 'org.gnome.console'],
};
// Web mail and chat in a browser, told by the window title.
const TITLES = {
    email: /\b(?:gmail|outlook|proton ?mail|fastmail|infomaniak mail|yahoo mail|zoho mail)\b/i,
    chat: /\b(?:slack|discord|whatsapp|messenger|telegram web|microsoft teams|google chat)\b/i,
};

export function categoryOf(wmClass, title = '') {
    const c = (wmClass ?? '').toLowerCase();
    for (const cat of ['email', 'chat', 'code']) {
        if (c && APPS[cat].includes(c))
            return cat;
    }
    for (const cat of ['email', 'chat']) {
        if (TITLES[cat].test(title ?? ''))
            return cat;
    }
    return 'other';
}

const INSTRUCTIONS = {
    'message': 'Clean up this dictated message: fix grammar, spelling and punctuation, remove hesitations, ' +
        'false starts and repetitions. Keep the wording, the tone and the language; add nothing.',
    'email': 'Turn this dictated text into the body of an email: a greeting line when the text has one or ' +
        'names the person, short paragraphs, a closing line when the text has one. Fix grammar and ' +
        'punctuation, keep the meaning, the tone and the language; invent no fact and no signature.',
    'notes': 'Turn this dictated text into short notes: one idea per line, each line starting with "- ", ' +
        'tasks first when there are any. Keep the language and every name, number and date.',
};

// The instruction for `mode`, '' when the words are written as said.
export function instructionFor(mode, customPrompt = '') {
    if (mode === 'custom')
        return (customPrompt ?? '').trim();
    return INSTRUCTIONS[mode] ?? '';
}

// -- translation ---------------------------------------------------------------
// Speak in one language, get the text in another: the same language model
// as the modes writes the whole dictation in the target language. Each
// entry: code, the name given to the model, the name shown in the menus.
export const LANGUAGES = [
    ['en', 'English', 'English'],
    ['fr', 'French', 'Français'],
    ['de', 'German', 'Deutsch'],
    ['es', 'Spanish', 'Español'],
    ['it', 'Italian', 'Italiano'],
    ['pt', 'Portuguese', 'Português'],
    ['nl', 'Dutch', 'Nederlands'],
    ['pl', 'Polish', 'Polski'],
    ['sv', 'Swedish', 'Svenska'],
    ['da', 'Danish', 'Dansk'],
    ['nb', 'Norwegian', 'Norsk'],
    ['fi', 'Finnish', 'Suomi'],
    ['cs', 'Czech', 'Čeština'],
    ['ro', 'Romanian', 'Română'],
    ['el', 'Greek', 'Ελληνικά'],
    ['hu', 'Hungarian', 'Magyar'],
    ['uk', 'Ukrainian', 'Українська'],
    ['ru', 'Russian', 'Русский'],
    ['tr', 'Turkish', 'Türkçe'],
    ['ar', 'Arabic', 'العربية'],
    ['zh', 'Chinese', '中文'],
    ['ja', 'Japanese', '日本語'],
    ['ko', 'Korean', '한국어'],
];
export const TRANSLATE_STYLES = ['native', 'faithful'];

export function languageName(code) {
    return LANGUAGES.find(l => l[0] === code)?.[1] ?? '';
}

export function languageLabel(code) {
    return LANGUAGES.find(l => l[0] === code)?.[2] ?? code;
}

// The instruction that puts a dictation into `code`. 'native': written as
// someone who grew up with the language would put it; 'faithful': close to
// the sentences as they were said. '' for a language we do not know.
export function translateInstruction(code, style = 'native') {
    const name = languageName(code);
    if (!name)
        return '';
    const common = `The text was dictated, in any language, by someone who may not be a native ${name} ` +
        `speaker. Drop hesitations, false starts and repetitions, and when the speaker changes their mind ` +
        `about a word, a name or a date, keep only the last version. Keep every idea, name, number and ` +
        `technical term; add nothing and explain nothing. If the text is already in ${name}, only fix it. ` +
        `Your whole answer is in ${name}.`;
    if (style === 'faithful') {
        return `Translate this text into ${name}. Stay close to the sentences as they were said, in ` +
            `correct ${name}, with the same tone and level of formality. ${common}`;
    }
    return `Write this text in ${name} the way an articulate native ${name} speaker would naturally ` +
        `put it: idiomatic wording and sentence structure, not a word-for-word translation, with the ` +
        `same meaning, tone and level of formality. ${common}`;
}

// A mode and a translation together: the mode shapes the text, and the
// result is in the target language.
export function withTranslation(instruction, code, style = 'native') {
    const translate = translateInstruction(code, style);
    if (!translate)
        return instruction ?? '';
    if (!instruction)
        return translate;
    return `${instruction} Then: ${translate}`;
}

// What cleans a block after the rules: 'rules' (nothing more), 'local' (the
// language model on this computer) or 'cloud' (the fast cloud model).
// The old `polish` switch, still on, means local. The cloud only counts
// when it is switched on with a provider the engine can talk to; else the
// rules alone, without a wait.
export function cleanupMode(settings) {
    let mode = settings.get_string('cleanup-model');
    if (mode === 'rules' && settings.get_boolean('polish'))
        mode = 'local';
    if (mode === 'cloud' &&
        !(settings.get_boolean('cloud-enabled') && settings.get_string('cloud-provider') === 'anthropic'))
        mode = 'rules';
    return mode;
}

// Who rewrites a dictation: `cloud` is the cloud model when it is switched
// on ({provider, model}), else null. A translated dictation has a setting of
// its own (translate-model): 'local' keeps it on this computer even with
// the cloud model on; 'cloud' uses the cloud model when there is one.
export const TRANSLATE_MODELS = ['local', 'cloud'];

export function rewriteModel(translated, translateModel, cloud) {
    if (!translated)
        return cloud ?? null;
    return translateModel === 'cloud' ? cloud ?? null : null;
}
