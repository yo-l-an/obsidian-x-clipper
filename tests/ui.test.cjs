const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain } = require('./helpers.cjs');

test('typed tags and suggestion buttons share state; there is no Clear all button', async () => {
	const h = harness(); const modal = new h.ClipPostModal(h.app, async () => {}, false, ['outside', 'foo', 'bar']);
	const input = h.widgets.find(w => w.setting === 'Tags');
	// The field starts empty; the last used tags are offered under it, not selected.
	assert.equal(input.value, '');
	assert.equal(modal.contentEl.querySelectorAll('.x-clipper-tag-btn').find(b => b.text === 'outside').attributes['aria-pressed'], 'false');
	await input.input('#foo #new');
	const buttons = modal.contentEl.querySelectorAll('.x-clipper-tag-btn');
	assert.equal(buttons.find(b => b.text === 'foo').attributes['aria-pressed'], 'true');
	buttons.find(b => b.text === 'bar').events.click(); assert.equal(input.value, '#foo #new #bar');
	await input.input('#new'); buttons.find(b => b.text === 'bar').events.click(); assert.equal(input.value, '#new #bar');
	assert(!h.widgets.some(w => w.label === 'Clear all'));
});

test('the tags field suggests the vault\'s tags while typing', () => {
	const h = harness();
	const note = (path, tags) => h.insert(new h.TFile(path, `---\ntags: [${tags.join(', ')}]\n---\nText`));
	note('a.md', ['art', 'tools']); note('b.md', ['art', 'artwork']); note('c.md', ['Art', 'smart', 'reading']);
	assert.deepEqual(plain(h.vaultTags(h.app)), ['art', 'artwork', 'reading', 'smart', 'tools']);
	const picked = [];
	const input = { value: '', selectionStart: 0, setSelectionRange(start) { this.selectionStart = start; } };
	const suggest = new h.TagSuggest(h.app, input, value => picked.push(value));
	const type = (value, caret = value.length) => { input.value = value; input.selectionStart = caret; return plain(suggest.getSuggestions()); };
	// Tags starting with the typed word first, then ones containing it; tags already in the field are left out.
	assert.deepEqual(type('#reading ar'), ['art', 'artwork', 'smart']);
	assert.deepEqual(type('#art ar'), ['artwork', 'smart']);
	assert.deepEqual(type('#reading '), []);
	assert.deepEqual(type('#art'), ['artwork', 'smart']);
	// Picking completes the word under the caret, as a #tag followed by a space.
	type('#reading ar #tools', 11);
	suggest.selectSuggestion('artwork');
	assert.equal(input.value, '#reading #artwork #tools'); assert.equal(input.selectionStart, 18);
	assert.deepEqual(picked, ['#reading #artwork #tools']); assert.equal(suggest.closed, 1);
	suggest.open(); assert.equal(suggest.isShowing, true); suggest.close(); assert.equal(suggest.isShowing, false);
});

test('the clip dialog keeps invalid input and sends a valid request, then closes', async () => {
	const h = harness(); const sent = [];
	const modal = new h.ClipPostModal(h.app, request => { sent.push(request); }, true, ['art'], false);
	modal.open();
	const area = h.widgets.find(w => w.kind === 'text' && !w.setting); const submit = h.widgets.find(w => w.label === 'Clip post');
	await area.input('https://x.com/a/status/1\nnot-a-link'); await submit.click();
	assert.equal(sent.length, 0); assert.match(h.notices.at(-1), /not-a-link/); assert(!modal.closed);
	await area.input('https://x.com/a/status/1\n\nhttps://x.com/b/status/2, https://x.com/a/status/1'); assert.equal(submit.label, 'Clip 3 posts');
	await submit.click(); assert(modal.closed);
	assert.deepEqual(plain(sent), [{ urls: ['https://x.com/a/status/1', 'https://x.com/b/status/2'], tags: '', shouldOpen: true, thread: false }]);
});

test('a clip from the dialog runs behind a progress dialog; failed links reopen the clip dialog', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings();
	const runs = [];
	plugin.clipPosts = async (urls, open, tags, report, thread) => { runs.push({ urls, tags, thread }); report({ type: 'fetch', index: 1, count: urls.length }); return urls.slice(1); };
	plugin.settings.lastManualTags = ['old'];
	plugin.openClipPostModal();
	assert.equal(h.widgets.find(w => w.setting === 'Tags').value, '');
	await h.widgets.find(w => w.kind === 'text' && !w.setting).input('https://x.com/a/status/1\nhttps://x.com/b/status/2');
	await h.widgets.find(w => w.setting === 'Tags').input('#art');
	await h.widgets.find(w => w.label === 'Clip 2 posts').click();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(runs.length, 1); assert.equal(runs[0].tags, '#art');
	const areas = h.widgets.filter(w => w.kind === 'text' && !w.setting);
	assert.equal(areas.length, 2); assert.equal(areas[1].value, 'https://x.com/b/status/2');
	assert.equal(h.widgets.filter(w => w.setting === 'Tags').at(-1).value, '#art');
	// An error keeps every link for the retry.
	plugin.clipPosts = async () => { throw Error('offline'); };
	await h.widgets.filter(w => w.label === 'Clip post').at(-1).click();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.match(h.notices.at(-1), /offline/);
	assert.equal(h.widgets.filter(w => w.kind === 'text' && !w.setting).at(-1).value, 'https://x.com/b/status/2');
});

// Records the notices that are created, to look inside them.
const watchNotices = h => { const shown = [], Base = h.mock.Notice; h.mock.Notice = class extends Base { constructor(...args) { super(...args); shown.push(this); } }; return shown; };
const progressView = el => {
	const box = el.querySelectorAll('.x-clipper-progress')[0];
	if (!box) return undefined;
	const [title, bar, status, row] = box.children;
	return { box, title, bar, status, row, cancel: row.children[0], background: row.children[1] };
};
const MB = 1024 * 1024;

test('the progress dialog shows every step, with Cancel download and Continue in background', () => {
	const h = harness(); const shown = watchNotices(h);
	let canceled = 0;
	const panel = new h.ClipProgressPanel(), modal = new h.ClipProgressModal(h.app, panel, 2), report = panel.report;
	modal.open();
	const d = progressView(modal.contentEl);
	assert.equal(d.title.text, 'Starting...'); assert.equal(d.cancel.hidden, true); assert.equal(d.background.text, 'Continue in background');
	report({ type: 'fetch', index: 1, count: 2 }); assert.equal(d.title.text, 'Fetching post 1 of 2...'); assert.equal(d.bar.value, 0);
	report({ type: 'fetch', index: 2, count: 2 }); assert.equal(d.bar.value, 0.1);
	report({ type: 'save', index: 1, count: 2 }); assert.equal(d.title.text, 'Saving post 1 of 2...'); assert.equal(d.bar.value, 0.2);
	report({ type: 'download-start', video: 1, author: 'alice', total: 40 * MB, cancel: () => { canceled++; } });
	report({ type: 'download-progress', received: 20 * MB });
	assert.equal(d.title.text, 'Saving post 1 of 2: downloading video 1 of @alice...'); assert.equal(d.status.text, '20.0 of 40.0 MB · 50%');
	assert.equal(d.bar.value, 0.4); assert.equal(d.cancel.hidden, false);
	// Continue in background: the same progress moves to a notice that stays until the end.
	d.background.events.click(); assert(modal.closed); assert.equal(modal.contentEl.children.length, 0);
	const notice = shown.at(-1), n = progressView(notice.messageEl);
	assert.equal(n.title.text, 'Saving post 1 of 2: downloading video 1 of @alice...'); assert.equal(n.bar.value, 0.4); assert.equal(n.background, undefined);
	n.cancel.events.click(); n.cancel.events.click(); assert.equal(canceled, 1); assert.equal(n.status.text, 'Canceling...'); assert.equal(n.cancel.disabled, true);
	report({ type: 'download-progress', received: 30 * MB }); assert.equal(n.status.text, 'Canceling...');
	report({ type: 'download-end' }); assert.equal(n.cancel.hidden, true); assert.equal(n.row.hidden, true); assert.equal(n.status.text, '');
	// A second video starts from 0 bytes: the bar does not move back.
	report({ type: 'download-start', video: 2, author: 'alice', total: 10 * MB, cancel: () => {} }); assert.equal(n.bar.value, 0.5); assert.equal(n.cancel.disabled, false);
	report({ type: 'download-end' });
	report({ type: 'save', index: 2, count: 2 }); assert(Math.abs(n.bar.value - 0.6) < 1e-9); assert.equal(n.title.text, 'Saving post 2 of 2...');
	modal.end(); assert.equal(notice.hidden, true);
	// Ending with the dialog open closes it, without a notice.
	const count = shown.length, quick = new h.ClipProgressModal(h.app, new h.ClipProgressPanel(), 1);
	quick.open(); quick.end(); assert(quick.closed); assert.equal(shown.length, count);
});

test('a clip without the dialog shows a notice for each long download only', () => {
	const h = harness(); const shown = watchNotices(h);
	const report = h.downloadNotices();
	report({ type: 'fetch', index: 1, count: 1 }); report({ type: 'save', index: 1, count: 1 });
	assert.equal(shown.length, 0);
	report({ type: 'download-start', video: 1, author: 'alice', cancel: () => {} }); report({ type: 'download-progress', received: 12 * MB });
	const n = progressView(shown[0].messageEl);
	assert.equal(n.title.text, 'Downloading video 1 of @alice...'); assert.equal(n.status.text, '12.0 MB'); assert.equal(n.background, undefined);
	report({ type: 'download-end' }); assert.equal(shown[0].hidden, true);
	report({ type: 'download-start', video: 2, author: 'alice', total: MB, cancel: () => {} });
	assert.equal(shown.length, 2);
});

test('batch clipping saves each post, summarizes once and copies every link', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); plugin.settings.copyPathToClipboard = true;
	h.setRequest(async ({ url }) => {
		const id = url.match(/(\d+)$/)[1];
		if (id === '3') return { status: 404, json: {} };
		return { status: 200, json: { code: 200, tweet: { id, url: `https://x.com/alice/status/${id}`, text: `Post ${id}`, created_timestamp: 1767225600, author: { name: 'Alice', screen_name: 'alice' } } } };
	});
	const failed = await plugin.clipPosts(['https://x.com/alice/status/1', 'https://x.com/alice/status/2', 'https://x.com/alice/status/3'], false, '#batch');
	assert.deepEqual(plain(failed), ['https://x.com/alice/status/3']);
	const notes = [...h.files.keys()].filter(p => p.endsWith('.md'));
	assert.equal(notes.length, 2);
	assert(!h.notices.some(n => /^Post saved|^Fetching/.test(n)));
	assert.match(h.notices.at(-1), /^Saved 2 of 3 posts\. 1 failed: https:\/\/x\.com\/alice\/status\/3/);
	assert.equal(h.operations.filter(o => o[0] === 'clipboard').at(-1)[1].split('\n').length, 2);
	await plugin.clipPosts(['https://x.com/alice/status/1', 'https://x.com/alice/status/2'], false, '');
	assert.match(h.notices.at(-1), /^Saved 0 of 2 posts\. 2 already saved, skipped\.$/);
});

test('empty manual tags replace previous selection and settings writes are serialized snapshots', async () => {
	const h = harness(), plugin = new h.Plugin();
	await plugin.recordTagHistory(['old'], []); await plugin.recordTagHistory([], []);
	assert.deepEqual(plain(plugin.settings.lastManualTags), []);
	const saved = []; let release;
	const pending = new Promise(resolve => { release = resolve; });
	plugin.saveData = async value => { if (!saved.length) { saved.push(value); await pending; } else saved.push(value); };
	plugin.settings.downloadImages = false; const first = plugin.saveSettings();
	plugin.settings.downloadImages = true; const second = plugin.saveSettings();
	await new Promise(resolve => setImmediate(resolve)); assert.equal(saved.length, 1); assert.equal(saved[0].downloadImages, false);
	release(); await Promise.all([first, second]); assert.equal(saved[1].downloadImages, true);
});

test('template apply validates before changing active settings; reset leaves other settings intact', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.downloadVideos = false;
	const container = new h.Element(), editorView = new h.TemplateEditor(h.app, plugin, container, () => {}); editorView.load(); await editorView.refreshPreview();
	const editor = h.widgets.find(w => w.setting === 'Markdown body'); await editor.input('{{unknown}}');
	await editorView.refreshPreview(); assert.equal(h.widgets.find(w => w.label === 'Save template').disabled, true);
	await editorView.save(); assert.equal(plugin.settings.templateMode, 'default');
	await editor.input('{{post_text}}'); await editorView.refreshPreview(); await editorView.save(); assert.equal(plugin.settings.templateMode, 'custom');
	await h.widgets.find(w => w.label === 'Reset draft to default').click(); assert.equal(plugin.settings.templateMode, 'custom');
	await editorView.refreshPreview(); await editorView.save(); assert.equal(plugin.settings.templateMode, 'default'); assert.equal(plugin.settings.downloadVideos, false);
	editorView.unload();
});

test('failed template persistence restores the previous active template', async () => {
	const h = harness(), plugin = new h.Plugin(); let closed = false;
	const editor = new h.TemplateEditor(h.app, plugin, new h.Element(), () => { closed = true; }); editor.load();
	const input = h.widgets.find(w => w.setting === 'Markdown body'); await input.input('{{post_text}}');
	plugin.failSettings = true;
	await editor.refreshPreview(); await editor.save(); assert.equal(plugin.settings.templateMode, 'default');
	assert.equal(closed, false); assert.equal(input.value, '{{post_text}}'); assert.equal(input.disabled, false); editor.unload();
});

test('saving closes the editor only after persistence and locks the draft while saving', async () => {
	const h = harness(), plugin = new h.Plugin(); let closeCount = 0, release;
	const editor = new h.TemplateEditor(h.app, plugin, new h.Element(), () => { closeCount++; editor.unload(); }); editor.load();
	const input = h.widgets.find(w => w.setting === 'Markdown body'); await input.input('[post_text]'); await editor.refreshPreview();
	const pending = new Promise(resolve => { release = resolve; });
	plugin.saveData = async value => { await pending; plugin.savedData = value; };
	const save = editor.save();
	assert.equal(closeCount, 0); assert.equal(input.disabled, true);
	assert.equal(h.widgets.find(w => w.label === 'Reset draft to default').disabled, true);
	release(); await save;
	assert.equal(plugin.savedData.noteTemplate, '[post_text]'); assert.equal(closeCount, 1);
	assert(h.renderCalls.at(-1).owner.unloaded);
});

test('a window-close failure does not roll back a successfully saved template', async () => {
	const h = harness(), plugin = new h.Plugin();
	const editor = new h.TemplateEditor(h.app, plugin, new h.Element(), () => { throw Error('window unavailable'); }); editor.load();
	await h.widgets.find(w => w.setting === 'Markdown body').input('[post_text]'); await editor.refreshPreview(); await editor.save();
	assert.equal(plugin.settings.noteTemplate, '[post_text]'); assert.equal(plugin.savedData.noteTemplate, '[post_text]');
	assert(h.notices.some(message => message.includes('saved, but the editor could not be closed'))); editor.unload();
});

test('the settings page opens an editor instead of embedding narrow textareas', async () => {
	const h = harness(), plugin = new h.Plugin(); let calls = 0; plugin.openTemplateEditor = async () => { calls++; };
	const definitions = new h.XClipperSettingTab(h.app, plugin).getSettingDefinitions();
	for (const group of definitions) for (const item of group.items) item.render(new h.mock.Setting(new h.Element()).setName(item.name));
	assert(!h.widgets.some(w => w.kind === 'textarea'));
	await h.widgets.find(w => w.label === 'Open template editor').click(); assert.equal(calls, 1);
	assert.deepEqual(plain(definitions.map(group => group.heading).filter(Boolean)), ['Media', 'Tags', 'Translations', 'Quotes and links', 'Templates']);
	const order = h.widgets.map(w => w.setting).filter(Boolean);
	assert.deepEqual(order.slice(0, 8), ['Posts folder', 'Copy note link to clipboard', 'Open saved note after saving', 'Clip whole threads', 'Ask for tags when sharing', 'Download images', 'Download videos', 'Link previews as covers']);
});

test('live preview uses one shared orientation sample and supports source mode without saving', async () => {
	const h = harness(), plugin = new h.Plugin(), container = new h.Element();
	const editor = new h.TemplateEditor(h.app, plugin, container, () => {}); editor.load(); await editor.refreshPreview();
	assert(h.renderCalls.at(-1).markdown.includes('Landscape preview'));
	assert(h.renderCalls.at(-1).markdown.includes('Portrait preview')); assert(!h.renderCalls.at(-1).markdown.includes('![['));
	assert.equal(h.widgets.filter(w => w.kind === 'dropdown').length, 1);
	assert(!h.widgets.some(w => w.selectEl?.attributes['aria-label'] === 'Preview sample'));
	await h.widgets.find(w => w.setting === 'Markdown body').input('# New title\n{{post_text}}'); await editor.refreshPreview();
	assert(h.renderCalls.at(-1).markdown.includes('# New title')); assert.equal(plugin.settings.templateMode, 'default');
	await h.widgets.find(w => w.selectEl?.attributes['aria-label'] === 'Preview display mode').input('source'); await editor.refreshPreview();
	const descendants = node => [node, ...node.children.flatMap(descendants)];
	assert(descendants(container).some(node => node.tag === 'pre' && node.text.startsWith('---\n')));
	assert.equal(h.operations.length, 0); editor.unload();
});

test('preview strips active embeds and HTML, and stale renders cannot replace newer output', async () => {
	const h = harness();
	const safe = h.preparePreviewMarkdown('![[local.jpg]]\n![remote](<https://example.test/a.png>)\n![ref][a]\n<img src="https://example.test/a.png">');
	assert(!safe.includes('![[')); assert(!safe.includes('<img')); assert(safe.includes('\\!\\[ref]'));
	const plugin = new h.Plugin(), container = new h.Element(); let release;
	h.app.renderHook = async markdown => { if (markdown.includes('Example Author')) await new Promise(resolve => { release = resolve; }); };
	const editor = new h.TemplateEditor(h.app, plugin, container, () => {}); editor.load();
	await h.widgets.find(w => w.setting === 'Markdown body').input('New preview'); await editor.refreshPreview();
	release(); await new Promise(resolve => setImmediate(resolve));
	const preview = container.querySelectorAll('.x-clipper-template-rendered')[0];
	assert.equal(preview.children[0].children[0].text, 'New preview\n');
	assert(h.renderCalls[0].owner.unloaded); editor.unload(); assert(h.renderCalls.at(-1).owner.unloaded);
});

test('saved custom templates are never replaced', () => {
	const h = harness();
	const old = '# {{title}}{{#if tags_inline}}\n\n{{tags_inline}}{{/if}}{{#if media}}\n\n{{media}}{{/if}}{{#if post_text}}\n\n{{post_text}}{{/if}}{{#if author_line}}\n\n{{author_line}}{{/if}}\n\n{{original_line}}\n\n{{saved_line}}{{#if properties}}\n\n## Properties\n\n{{properties}}{{/if}}';
	assert.equal(h.normalizeSettings({ noteTemplate: old }).noteTemplate, old);
	assert.equal(h.normalizeSettings({ templateMode: 'custom', noteTemplate: 'My {{properties}} section' }).noteTemplate, 'My {{properties}} section');
});

test('desktop editor opens a popout, reuses the existing leaf and mobile falls back to a dialog', async () => {
	const h = harness(), plugin = new h.Plugin(); const calls = [];
	const leaf = { setViewState: async state => calls.push(state), detach() {} };
	h.app.workspace.getLeavesOfType = () => [];
	h.app.workspace.openPopoutLeaf = options => { calls.push(options); return leaf; };
	h.app.workspace.revealLeaf = async found => { assert.equal(found, leaf); };
	await plugin.openTemplateEditor(); assert.equal(calls[1].type, h.TEMPLATE_EDITOR_VIEW);
	h.app.workspace.getLeavesOfType = () => [leaf]; await plugin.openTemplateEditor(); assert.equal(calls.length, 2);
	h.app.workspace.getLeavesOfType = () => []; h.mock.Platform.isDesktopApp = false;
	await plugin.openTemplateEditor(); assert(h.widgets.some(w => w.setting === 'Markdown body'));
	h.app.workspace.detachLeavesOfType = () => {}; plugin.onunload();
});

test('the clip dialog fields opt out of password managers and autofill', () => {
	const h = harness(); new h.ClipPostModal(h.app, async () => []);
	for (const field of [h.widgets.find(w => w.kind === 'text' && !w.setting), h.widgets.find(w => w.setting === 'Tags')]) {
		const a = field.inputEl.attributes;
		assert.equal(a.autocomplete, 'off'); assert.equal(a['data-1p-ignore'], 'true'); assert.equal(a['data-lpignore'], 'true'); assert.equal(a['data-bwignore'], 'true');
	}
});

test('recent tags: the last typed, then the latest saved posts\' tags, then the stored history, then the vault\'s most used', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings();
	const note = (path, frontmatter) => h.insert(new h.TFile(path, `---\n${frontmatter}\n---\nText`));
	h.files.set('Saved/X', new h.TFolder('Saved/X')); h.files.get('Saved/X').parent = h.files.get('/');
	h.files.set('Saved/X/quoted', new h.TFolder('Saved/X/quoted'));
	// Created in this order; date_saved, when there, says which is newest.
	note('Saved/X/a.md', 'date_saved: 2026-01-05T10:00:00\ntags: [newest]');
	note('Saved/X/b.md', 'tags: [art, tools]');
	note('Saved/X/c.md', 'date_saved: 2026-01-01T10:00:00\ntags: oldest');
	note('Saved/X/d.md', 'date_saved: 2026-01-03T10:00:00\ntags: [middle, Art]');
	note('Saved/X/e.md', 'date_saved: 2026-01-02T10:00:00\ntags: [older]');
	note('Saved/X/f.md', 'date_saved: 2026-01-04T10:00:00\ntags: [second]');
	note('Saved/X/quoted/q.md', 'tags: [quoted]');
	note('elsewhere.md', 'tags: [outside]');
	// Settings reset: the 5 latest notes (b.md has no date_saved: its file is the newest), then the vault's other tags.
	assert.deepEqual(plain(plugin.recentTags()), ['art', 'tools', 'newest', 'second', 'middle', 'older', 'oldest', 'outside', 'quoted']);
	// With a stored history: the last typed tags first, the most used ones last.
	plugin.settings.lastManualTags = ['typed'];
	plugin.settings.recentTagHistory = [{ manual: ['used'], auto: [], all: ['used'] }, { manual: ['used', 'tools'], auto: [], all: ['used', 'tools'] }];
	assert.deepEqual(plain(plugin.recentTags()), ['typed', 'art', 'tools', 'newest', 'second', 'middle', 'older', 'used', 'oldest', 'outside', 'quoted']);
	// The vault's tags, most used first, up to 60 in all.
	for (let i = 0; i < 80; i++) note(`Saved/X/many-${i}.md`, `tags: [many${String(i).padStart(2, '0')}${i < 3 ? ', popular' : ''}]`);
	const many = plugin.recentTags();
	assert.equal(many.length, 60); assert(many.indexOf('popular') > many.indexOf('typed') && many.indexOf('popular') < many.indexOf('many00'), 'most used first');
	// Without the notes, the stored history still works.
	h.app.vault.getMarkdownFiles = () => { throw Error('not ready'); };
	assert.deepEqual(plain(plugin.recentTags()), ['typed', 'used', 'tools']);
});

test('the clip dialog keeps its options in a closed section whose summary lists those that are on', async () => {
	const h = harness();
	const open = (...args) => { h.widgets.length = 0; return new h.ClipPostModal(h.app, () => {}, ...args); };
	const modal = open(true, [], true, '', '', true);
	const section = modal.contentEl.querySelectorAll('.x-clipper-section')[0];
	const summary = () => modal.contentEl.querySelectorAll('.x-clipper-section-summary')[0].text;
	assert.equal(section.open, false);
	assert.equal(modal.contentEl.querySelectorAll('.x-clipper-section-title')[0].text, 'Options');
	assert.equal(summary(), 'Clip whole thread, Translation first, Open after saving');
	const toggle = name => h.widgets.find(w => w.setting === name);
	await toggle('Clip whole thread').input(false);
	assert.equal(summary(), 'Translation first, Open after saving');
	await toggle('Translation first').input(false); await toggle('Open after saving').input(false);
	assert.equal(summary(), 'None');
	// Without translations, no Translation first.
	const plain = open(false, [], true);
	assert.equal(plain.contentEl.querySelectorAll('.x-clipper-section-summary')[0].text, 'Clip whole thread');
	assert.equal(h.widgets.some(w => w.setting === 'Translation first'), false);
});

test('the clip and share dialogs share one tag field: same placeholder, Enter submits', async () => {
	const h = harness();
	const enter = () => { const field = h.widgets.find(w => w.setting === 'Tags'); assert.equal(field.placeholder, '#tag #here'); field.inputEl.events.keydown({ key: 'Enter', preventDefault() {} }); return field; };
	h.widgets.length = 0;
	const sent = [];
	new h.ClipPostModal(h.app, request => { sent.push(request); }, false, [], false, 'https://x.com/alice/status/42');
	const clipTags = enter();
	assert.equal(sent.length, 1, 'Enter in Tags clips');
	h.widgets.length = 0;
	let shared = 'pending';
	const share = new h.ShareTagsModal(h.app, [], tags => { shared = tags; });
	const field = enter(); share.close();
	assert.equal(shared, '');
	assert.notEqual(field, clipTags);
});

test('posts folder: Saved/X by default, subfolders allowed, with folder suggestions', async () => {
	const h = harness(), plugin = new h.Plugin();
	assert.equal(h.normalizeSettings({}).postsFolder, 'Saved/X');
	assert.equal(h.normalizeSettings({ postsFolder: ' Archive/Social/X/ ' }).postsFolder, 'Archive/Social/X');
	for (const path of ['Saved', 'Saved/X', 'Archive', 'Archive/Old X']) await plugin.ensureFolderExists(path, []);
	const input = { value: '' }, picked = [];
	const suggest = new h.FolderSuggest(h.app, input, value => picked.push(value));
	assert.deepEqual(plain(suggest.getSuggestions('sa')), ['Saved', 'Saved/X'], 'the root is not offered');
	assert.deepEqual(plain(suggest.getSuggestions('x')), ['Archive/Old X', 'Saved/X'], 'containing the typed text');
	suggest.selectSuggestion('Saved/X');
	assert.deepEqual([input.value, picked], ['Saved/X', ['Saved/X']]);
});
