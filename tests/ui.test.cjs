const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain } = require('./helpers.cjs');

test('typed tags and suggestion buttons share state; there is no Clear all button', async () => {
	const h = harness(); const modal = new h.ClipPostModal(h.app, async () => {}, false, ['foo', 'bar'], ['outside']);
	const input = h.widgets.find(w => w.setting === 'Tags');
	assert.equal(input.value, '#outside');
	assert(modal.contentEl.querySelectorAll('.x-post-saver-tag-btn').some(b => b.text === '#outside'));
	await input.input('#foo #new');
	const buttons = modal.contentEl.querySelectorAll('.x-post-saver-tag-btn');
	assert.equal(buttons.find(b => b.text === '#foo').attributes['aria-pressed'], 'true');
	buttons.find(b => b.text === '#bar').events.click(); assert.equal(input.value, '#foo #new #bar');
	await input.input('#new'); buttons.find(b => b.text === '#bar').events.click(); assert.equal(input.value, '#new #bar');
	assert(!h.widgets.some(w => w.label === 'Clear all'));
});

test('invalid URL and failed submissions keep modal input, successful save closes it', async () => {
	const h = harness(); let calls = 0;
	const modal = new h.ClipPostModal(h.app, async () => { calls++; throw Error('offline'); });
	const url = h.widgets.find(w => w.kind === 'text' && !w.setting); const submit = h.widgets.find(w => w.label === 'Clip post');
	await url.input('bad'); await submit.click(); assert.equal(calls, 0); assert(!modal.closed);
	await url.input('https://x.com/a/status/1'); await submit.click(); assert.equal(calls, 1); assert(!modal.closed); assert.equal(url.value, 'https://x.com/a/status/1'); assert.equal(url.disabled, false);
	const next = new h.ClipPostModal(h.app, async () => []);
	const controls = h.widgets.filter(w => w.kind === 'text' && !w.setting); await controls.at(-1).input('https://x.com/a/status/2');
	await h.widgets.filter(w => w.label === 'Clip post').at(-1).click(); assert(next.closed);
});

test('several links are clipped in one go; failed links stay in the dialog', async () => {
	const h = harness(); const calls = [];
	const modal = new h.ClipPostModal(h.app, async (urls, open, tags, progress) => { calls.push(urls); progress(1, urls.length); return urls.slice(1); });
	modal.open();
	const area = h.widgets.find(w => w.kind === 'text' && !w.setting); const submit = h.widgets.find(w => w.label === 'Clip post');
	await area.input('https://x.com/a/status/1\nnot-a-link'); await submit.click(); assert.equal(calls.length, 0); assert.match(h.notices.at(-1), /not-a-link/);
	await area.input('https://x.com/a/status/1\n\nhttps://x.com/b/status/2, https://x.com/a/status/1'); assert.equal(submit.label, 'Clip 3 posts');
	await submit.click(); assert.deepEqual(plain(calls[0]), ['https://x.com/a/status/1', 'https://x.com/b/status/2']);
	assert(!modal.closed); assert.equal(area.value, 'https://x.com/b/status/2'); assert.equal(submit.label, 'Clip post');
});

test('the dialog shows the progress of every step, with Cancel download and Continue in background', async () => {
	const h = harness();
	const shown = []; const Base = h.mock.Notice;
	h.mock.Notice = class extends Base { constructor(...args) { super(...args); shown.push(this); } };
	let canceled = 0, checked = false;
	const view = el => { const box = el.querySelectorAll('.x-clipper-download')[0]; const [title, bar, status, row] = box.children; return { box, title, bar, status, cancel: row.children[0], background: row.children[1] }; };
	const modal = new h.ClipPostModal(h.app, async (urls, open, tags, progress) => {
		const host = modal.contentEl.querySelectorAll('.x-clipper-download-dialog')[0];
		const d = view(host);
		assert.equal(host.hidden, false); assert.equal(d.cancel.hidden, true); assert.equal(d.background.text, 'Continue in background');
		progress('Fetching', 1, 2); assert.equal(d.title.text, 'Fetching post 1 of 2...'); assert.equal(d.bar.value, 0);
		progress('Fetching', 2, 2); assert.equal(d.bar.value, 0.1);
		progress('Saving', 1, 2); assert.equal(d.title.text, 'Saving post 1 of 2...'); assert.equal(d.bar.value, 0.2);
		const download = { title: 'Downloading video 1 of @a', status: '28.5 of 57.0 MB · 50%', cancel: () => { canceled++; } };
		progress('Downloading', 28.5, 57, download);
		assert.equal(d.title.text, 'Saving post 1 of 2: downloading video 1 of @a...'); assert.equal(d.status.text, '28.5 of 57.0 MB · 50%');
		assert.equal(d.bar.value, 0.4); assert.equal(d.cancel.hidden, false);
		// Continue in background: the same progress moves to a notice that stays until the end.
		d.background.events.click(); assert(modal.closed);
		const notice = shown.at(-1), n = view(notice.messageEl);
		assert.equal(n.title.text, 'Saving post 1 of 2: downloading video 1 of @a...'); assert.equal(n.bar.value, 0.4);
		assert.equal(n.background, undefined);
		n.cancel.events.click(); assert.equal(canceled, 1); assert.equal(n.status.text, 'Canceling...'); assert.equal(n.cancel.disabled, true);
		progress('Downloading', 40, 57, download); assert.equal(n.status.text, 'Canceling...');
		progress('Downloaded', 0, 0); assert.equal(n.cancel.hidden, true); assert.equal(n.status.text, '');
		progress('Saving', 2, 2); assert(Math.abs(n.bar.value - 0.6) < 1e-9); assert.equal(n.title.text, 'Saving post 2 of 2...');
		checked = notice;
		return [];
	});
	modal.open();
	assert.equal(modal.contentEl.querySelectorAll('.x-clipper-download-dialog')[0].hidden, true);
	await h.widgets.find(w => w.kind === 'text' && !w.setting).input('https://x.com/a/status/1\nhttps://x.com/b/status/2');
	await h.widgets.find(w => w.label === 'Clip 2 posts').click();
	assert(checked, h.notices.join(' | ')); assert.equal(checked.hidden, true);
	// Finishing with the dialog open closes it without a background notice.
	const count = shown.length;
	const quick = new h.ClipPostModal(h.app, async () => []);
	quick.open();
	await h.widgets.filter(w => w.kind === 'text' && !w.setting).at(-1).input('https://x.com/a/status/1');
	await h.widgets.filter(w => w.label === 'Clip post').at(-1).click();
	assert(quick.closed); assert.equal(shown.length, count);
});

test('failed links reopen the dialog when it was closed during the save', async () => {
	const h = harness();
	let finish; const start = h.widgets.length;
	const manual = new h.ClipPostModal(h.app, () => new Promise(resolve => { finish = resolve; }), false, [], [], true);
	manual.open();
	await h.widgets.slice(start).find(w => w.kind === 'text' && !w.setting).input('https://x.com/a/status/1\nhttps://x.com/b/status/2');
	await h.widgets.find(w => w.setting === 'Tags').input('#art');
	const clicked = h.widgets.slice(start).find(w => w.label === 'Clip 2 posts').click();
	manual.close(); finish(['https://x.com/b/status/2']); await clicked;
	const reopened = h.widgets.slice(start).filter(w => w.kind === 'text' && !w.setting);
	assert.equal(reopened.length, 2); assert.equal(reopened[1].value, 'https://x.com/b/status/2');
	assert.equal(h.widgets.filter(w => w.setting === 'Tags').at(-1).value, '#art');
	// Nothing failed: no new dialog.
	const before = h.widgets.length;
	const ok = new h.ClipPostModal(h.app, async () => []);
	ok.open();
	await h.widgets.slice(before).find(w => w.kind === 'text' && !w.setting).input('https://x.com/a/status/1');
	const click = h.widgets.slice(before).find(w => w.label === 'Clip post').click(); ok.close(); await click;
	assert.equal(h.widgets.slice(before).filter(w => w.kind === 'text' && !w.setting).length, 1);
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
	const tab = new h.XClipperSettingTab(h.app, plugin); tab.display();
	assert(!h.widgets.some(w => w.kind === 'textarea'));
	await h.widgets.find(w => w.label === 'Open template editor').click(); assert.equal(calls, 1);
	assert.deepEqual([...h.headings], ['Media', 'Tags', 'Quotes and links', 'Templates']);
	const order = h.widgets.map(w => w.setting).filter(Boolean);
	assert.deepEqual(order.slice(0, 6), ['Posts folder', 'Copy note link to clipboard', 'Open saved note after saving', 'Clip whole threads', 'Download images', 'Download videos']);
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
