const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post } = require('./helpers.cjs');

const reference = { screenName: 'alice', statusId: '42' };
const fx = (extra = {}) => ({ status: 200, json: { tweet: { id: '42', text: '@bob Saludos desde el futuro', lang: 'es', author: { name: 'Alice', screen_name: 'alice' }, ...extra } } });
const translation = { text: 'Greetings from the future', source_lang: 'es', source_lang_en: 'Spanish', target_lang: 'en', provider: 'grok' };

test('translations: asked from FxTwitter in the chosen language, kept unless missing or the same text', async () => {
	const h = harness();
	const urls = [];
	const request = response => async url => { urls.push(url); return response; };
	const translated = await h.fetchPostData(reference, request(fx({ translation })), undefined, 'en');
	assert.equal(urls[0], 'https://api.fxtwitter.com/alice/status/42/en');
	assert.deepEqual(plain(translated.translation), { text: 'Greetings from the future', sourceLang: 'es', targetLang: 'en' });
	await h.fetchPostData(reference, request(fx()), undefined);
	assert.equal(urls[1], 'https://api.fxtwitter.com/alice/status/42', 'no language: no translation asked');
	assert.equal((await h.fetchPostData(reference, request(fx({ translation: { ...translation, text: ' @bob  saludos desde el FUTURO ' } })), undefined, 'en')).translation, undefined, 'the same text is no translation');
	assert.equal((await h.fetchPostData(reference, request(fx({ translation: { text: '  ' } })), undefined, 'en')).translation, undefined);
	assert.equal((await h.fetchPostData(reference, request(fx({ translation: null })), undefined, 'en')).translation, undefined);
	// Languages as FxTwitter takes them: Obsidian's "fr", "en-gb" or "zh-tw".
	assert.deepEqual(['fr', 'en-gb', 'zh-TW', 'pt_BR', 'x', ''].map(h.translationLanguage), ['fr', 'en-gb', 'zh-tw', 'pt-br', undefined, undefined]);
	await h.fetchPostData(reference, request(fx()), undefined, 'zh_TW');
	assert.equal(urls.at(-1), 'https://api.fxtwitter.com/alice/status/42/zh-tw');
});

test('translations: the note shows both languages in tabs, the preferred one first, and is named after the translation', () => {
	const h = harness();
	const settings = h.normalizeSettings({});
	const data = { post: post({ text: 'Saludos desde el futuro\nSegunda línea', translation: { text: 'Greetings from the future\nSecond line', sourceLang: 'es', targetLang: 'en' } }), media: [], manualTags: [], autoTags: [], savedAt: new Date(Date.UTC(2026, 0, 2)) };
	const body = h.renderNote(data, settings).split('\n---\n\n')[1];
	// Plain text, no quote block: each language after its title, then the end marker.
	assert(body.includes('<span class="x-clipper-language">Translated from Spanish</span>\n\nGreetings from the future  \nSecond line\n\n<span class="x-clipper-language">Original</span>\n\nSaludos desde el futuro  \nSegunda línea\n\n<!-- x-clipper-languages-end -->') || /language">Translated from Spanish<\/span>\n\nGreetings from the future[^>]*\n\n<span class="x-clipper-language">Original<\/span>\n\nSaludos desde el futuro[^<]*\n\n<!-- x-clipper-languages-end -->/.test(body), body);
	assert.doesNotMatch(body.slice(body.indexOf('<span class="x-clipper-language">'), body.indexOf('<!-- x-clipper-languages-end -->')), /^>/m, 'no quote block');
	// Properties: the languages, under date_saved.
	const fm = h.frontmatter(h.renderNote(data, settings));
	assert.deepEqual([fm.translated_from, fm.translated_to], ['es', 'en']);
	assert.deepEqual(Object.keys(fm).slice(Object.keys(fm).indexOf('date_saved'), Object.keys(fm).indexOf('date_saved') + 3), ['date_saved', 'translated_from', 'translated_to']);
	assert(!('translated_from' in h.frontmatter(h.renderNote({ ...data, post: post({ text: 'Hi' }) }, settings))), 'no translation: no languages');
	const originalFirst = h.renderNote(data, { ...settings, translationFirst: false });
	assert.match(originalFirst, /language">Original<\/span>\n\nSaludos[^]*\n\n<span class="x-clipper-language">Translated from Spanish<\/span>\n\nGreetings/);
	assert.equal(h.renderFileName(data.post, data.savedAt, settings), 'Greetings from the future Second line.md');
	assert.equal(h.renderFileName(data.post, data.savedAt, { ...settings, translationFirst: false }), 'Saludos desde el futuro Segunda línea.md', 'named after the language shown first');
	// Edited tab titles; a translation without its language.
	const labels = { ...settings.labels, translatedTab: 'Traduit ([source_language])', originalTab: 'VO' };
	assert.match(h.renderNote(data, { ...settings, labels }), /language">Traduit \(Spanish\)<[^]*language">VO</);
	assert.match(h.renderNote({ ...data, post: { ...data.post, translation: { text: 'Hello' } } }, settings), /language">Translation<\/span>\n\nHello\n\n<span class="x-clipper-language">Original/);
	// Variables: [translated_text] alone, [translation_lang]; the YAML keeps the original text.
	const custom = { ...settings, templateMode: 'custom', noteTemplate: '[translated_text] ([translation_lang])', frontmatterTemplate: 'text: "[post_text]"\ntranslated: "[translated_text]"' };
	const note = h.renderNote(data, custom);
	assert.match(note, /text: "Saludos desde el futuro\\nSegunda línea"|text: \|-?\n\s+Saludos/);
	assert.match(note, /translated: /); assert.match(note, /Greetings from the future\nSecond line \(en\)\n$/);
	// No translation: the text as before.
	const plainNote = h.renderNote({ ...data, post: post({ text: 'Hello there' }) }, settings);
	assert.doesNotMatch(plainNote, /x-clipper-(tab|language)/);
	// Thread posts get their tabs too.
	const thread = h.renderNote({ ...data, thread: [{ post: post({ id: '43', text: 'Adiós', translation: { text: 'Bye', sourceLang: 'es' } }), media: [] }] }, settings);
	assert.equal((thread.match(/x-clipper-languages-end/g) || []).length, 2);
});

test('translations: settings, the clip dialog toggle and the clip flow', async () => {
	const h = harness();
	assert.deepEqual(plain(['translatePosts', 'translationLanguage', 'translationFirst', 'openAfterSave'].map(key => h.normalizeSettings({})[key])), [true, '', true, true]);
	assert.deepEqual(plain(['translatePosts', 'translationLanguage', 'translationFirst'].map(key => h.normalizeSettings({ translatePosts: true, translationLanguage: ' fr ', translationFirst: false })[key])), [true, 'fr', false]);
	// The dialog's toggle shows only with translations on, and is sent with the request.
	h.widgets.length = 0;
	const sent = [];
	new h.ClipPostModal(h.app, request => { sent.push(request); }, false, [], false, 'https://x.com/alice/status/42', '', true);
	const toggle = h.widgets.find(w => w.setting === 'Translation first');
	assert(toggle); await toggle.input(false);
	h.widgets.find(w => w.kind === 'button' && w.label === 'Clip post').click();
	assert.equal(sent[0].translationFirst, false);
	h.widgets.length = 0;
	new h.ClipPostModal(h.app, request => { sent.push(request); }, false, [], false, 'https://x.com/alice/status/42');
	assert.equal(h.widgets.find(w => w.setting === 'Translation first'), undefined);
	h.widgets.find(w => w.kind === 'button' && w.label === 'Clip post').click();
	assert.equal('translationFirst' in sent[1], false);
	// Clipping: the post is asked in the chosen language (else Obsidian's), and the dialog's order wins.
	const plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.askToUpdateExisting = async () => true;
	const urls = [];
	h.setRequest(async ({ url }) => { urls.push(url); return fx({ translation }); });
	await plugin.clipPost('https://x.com/alice/status/42', false, '');
	assert.equal(urls.at(-1), 'https://api.fxtwitter.com/alice/status/42', 'translations off');
	assert.doesNotMatch(h.vault.getMarkdownFiles()[0].content, /x-clipper-tab/);
	plugin.settings.translatePosts = true;
	await plugin.clipPosts(['https://x.com/alice/status/42'], false, '', undefined, false, false);
	assert.equal(urls.at(-1), 'https://api.fxtwitter.com/alice/status/42/en', "Obsidian's language");
	const file = h.vault.getMarkdownFiles()[0];
	assert.match(file.name, /^@bob Saludos desde el futuro/, 'original first: named after the original');
	assert.match(file.content, /language">Original<[^]*language">Translated from Spanish</);
	plugin.settings.translationLanguage = 'fr';
	await plugin.clipPost('https://x.com/alice/status/42', false, '');
	assert.equal(urls.at(-1), 'https://api.fxtwitter.com/alice/status/42/fr');
	assert.match(h.vault.getMarkdownFiles()[0].content, /language">Translated from Spanish<[^]*language">Original</, 'the setting by default');
	assert.match(h.vault.getMarkdownFiles()[0].name, /^Greetings from the future/, 'renamed after the translation');
	// The dialog opens with its toggle when translations are on.
	h.widgets.length = 0; plugin.settings.translationFirst = false;
	plugin.openClipPostModal();
	assert.equal(h.widgets.find(w => w.setting === 'Translation first').value, false);
});

test('translations: one tab menu at the top of the note, above the author, for every post of a thread', () => {
	const h = harness();
	const settings = h.normalizeSettings({});
	const savedAt = new Date(Date.UTC(2026, 0, 2));
	const es = (id, text, translated) => post({ id, text, translation: { text: translated, sourceLang: 'es' } });
	const data = { post: es('42', 'Hola', 'Hello'), media: [], manualTags: [], autoTags: [], savedAt, thread: [{ post: es('43', 'Adiós', 'Bye'), media: [] }] };
	const body = h.renderNote(data, settings).split('\n---\n\n')[1];
	assert.match(body, /^> \[!x-clipper-translation\]\n> - Translated from Spanish\n> - Original\n\n> \[!x-clipper-author\]/);
	assert.equal((body.match(/x-clipper-translation/g) || []).length, 1, 'one menu for the thread');
	assert.equal((body.match(/x-clipper-languages-end/g) || []).length, 2);
	assert.match(h.renderNote(data, { ...settings, translationFirst: false }), /> \[!x-clipper-translation\]\n> - Original\n> - Translated from Spanish/);
	// Only a later post translated: the menu still comes first.
	const later = h.renderNote({ ...data, post: post({ id: '42', text: 'Hi' }) }, settings);
	assert.match(later.split('\n---\n\n')[1], /^> \[!x-clipper-translation\]/);
	// No tabs in the note (no translation, or a template without [post_text]): no menu.
	assert.doesNotMatch(h.renderNote({ ...data, post: post({ text: 'Hi' }), thread: [] }, settings), /x-clipper-translation/);
	assert.doesNotMatch(h.renderNote(data, { ...settings, templateMode: 'custom', noteTemplate: '[translated_text]' }), /x-clipper-translation/);
});

test('translations: the plugin finds each post\'s languages and hides all but the one shown', () => {
	const h = harness();
	const lines = ['> [!x-clipper-author]', '> Alice', '', '<span class="x-clipper-language">Translated from Spanish</span>', '', 'Hello', 'there', '', 'Second paragraph', '',
		'<span class="x-clipper-language">Original</span>', '', 'Hola', '', '<!-- x-clipper-languages-end -->', '', 'After'];
	const groups = h.languageGroups(lines);
	assert.deepEqual(plain(groups), [{ start: 3, end: 14, languages: [{ from: 5, to: 8 }, { from: 12, to: 12 }] }]);
	// Live preview hides the titles, the other language and the marker, around the text shown.
	assert.deepEqual(plain(h.hiddenLines(groups, 0)), [[3, 4], [9, 14]]);
	assert.deepEqual(plain(h.hiddenLines(groups, 1)), [[3, 11], [13, 14]]);
	assert.deepEqual(plain(h.hiddenLines(groups, 5)), [[3, 11], [13, 14]], 'clamped to the last language');
	// No end marker, or a single language: nothing to switch.
	assert.deepEqual(plain(h.languageGroups(lines.slice(0, 14))), []);
	assert.deepEqual(plain(h.languageGroups(lines.slice(10))), []);
	// Reading view: each section is marked by its lines.
	const text = lines.join('\n');
	const section = (lineStart, lineEnd) => {
		const el = { attributes: {}, classes: new Set(), setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k] ?? null; }, classList: { add: n => el.classes.add(n), toggle: (n, on) => on ? el.classes.add(n) : el.classes.delete(n) } };
		h.markSection(el, 'note.md', { text, lineStart, lineEnd });
		return el;
	};
	const [title, first, second, original, end, after, author] = [section(3, 3), section(5, 6), section(8, 8), section(12, 12), section(14, 14), section(16, 16), section(0, 1)];
	assert(title.classes.has('x-clipper-language-marker') && end.classes.has('x-clipper-language-marker'));
	assert(!first.classes.has('x-clipper-language-hidden') && !second.classes.has('x-clipper-language-hidden'));
	assert(original.classes.has('x-clipper-language-hidden'));
	assert.deepEqual([after.attributes, author.attributes, [...after.classes]], [{}, {}, []], 'outside the languages: untouched');
	h.markSection(after, 'note.md', null);
});
