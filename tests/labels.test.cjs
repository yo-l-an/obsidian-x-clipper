const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post, note } = require('./helpers.cjs');

test('labels have defaults, are normalized safely, and saved formats are kept as they are', () => {
	const h = harness(), settings = h.normalizeSettings();
	assert.deepEqual(plain(settings.labels), plain(h.DEFAULT_LABELS)); assert.equal(settings.labels.fileName, '[post_text:80]'); assert.equal(h.normalizeSettings({ labels: { fileName: '[post_text:48]' } }).labels.fileName, '[post_text:48]');
	const custom = h.normalizeSettings({ labels: { title: '  ', author: '', saved: 'Clipped\non', image: 5 } });
	assert.equal(custom.labels.title, 'Post by [author_name]'); assert.equal(custom.labels.author, ''); assert.equal(custom.labels.saved, 'Clipped on'); assert.equal(custom.labels.image, 'Image');
	const old = h.normalizeSettings({ labels: { fileName: '[author_name] - [post_text]' }, keep: 1 });
	assert.equal(old.labels.fileName, '[author_name] - [post_text]'); assert.equal(old.keep, 1);
});

test('custom title, line labels and media labels are used in notes', () => {
	const h = harness();
	const settings = h.normalizeSettings({ skippedMediaMode: 'links', downloadImages: false, labels: { title: 'Tweet from @[author_screen_name] [unknown]', author: '', original: 'Source', originalLink: 'Open *post*', saved: 'Clipped', image: 'Picture', downloadFailed: '' },
		templateMode: 'custom', frontmatterTemplate: '', noteTemplate: '# [title]\n\n[author_line]\n\n[media]\n\n[original_line]\n\n[saved_line]' });
	const p = post({ media: [{ kind: 'image', sourceUrl: 'https://pbs.twimg.com/a.jpg', index: 1 }] });
	const output = h.renderNote(note(p, { media: [{ ...p.media[0], status: 'skipped' }] }), settings);
	assert(output.includes('# Tweet from @alice \\[unknown\\]\n')); assert(output.includes('\n[Alice](<https://x.com/alice>)\n'));
	assert(output.includes('**Source:** [Open \\*post\\*](<https://x.com/alice/status/123456789>)')); assert(output.includes('**Clipped:** '));
	assert(output.includes('[Picture 1](<https://pbs.twimg.com/a.jpg>)')); assert(!output.includes('Post by'));
});

test('[name:N] truncates with an ellipsis only when the text is longer', () => {
	const h = harness(), values = new Map([['post_text', 'A'.repeat(47) + ' tail'], ['author_name', 'Alice']]);
	assert.equal(h.truncate('short', 48), 'short'); assert.equal(h.truncate('x'.repeat(48), 48), 'x'.repeat(48)); assert.equal(h.truncate('x'.repeat(49), 48), 'x'.repeat(48) + '…');
	assert.equal(h.truncate('😀'.repeat(3), 2), '😀😀…'); assert.equal(h.fillFormat('[post_text:48]', values), 'A'.repeat(47) + '…');
	assert.equal(h.fillFormat('[author_name:3] [unknown:5] [author_name]', values), 'Ali… [unknown:5] Alice');
});

test('default note title is the first 80 characters of the post, without links or the ID', () => {
	const h = harness(), when = new Date('2026-01-01T12:00:00Z'), settings = h.normalizeSettings();
	const long = post({ text: 'Just shipped: https://example.com/x a new release of our app with dark mode, offline sync, widgets and a faster search & more' });
	assert.equal(h.renderFileName(long, when, settings), 'Just shipped a new release of our app with dark mode, offline sync, widgets and….md');
	assert.equal(h.renderFileName(post({ text: 'Short post' }), when, settings), 'Short post.md');
	assert.equal(h.renderFileName(post({ text: 'https://example.com only a link' }), when, settings), 'only a link.md');
	assert.equal(h.renderFileName(post({ text: '' }), when, settings), 'Post by Alice.md');
	assert.equal(h.renderFileName(post({ text: 'ignored', articleTitle: 'Big: Ideas?' }), when, settings), 'Big Ideas.md');
	assert.equal(h.renderFileName(post({ text: 'A [b] \\c', textIsMarkdown: true }), when, settings), 'A b c.md');
});

test('the post ID is added when the YAML cannot identify the post, and custom formats work', () => {
	const h = harness(), when = new Date('2026-01-01T12:00:00Z'), p = post({ text: 'Hello world' });
	const noUrl = h.normalizeSettings({ templateMode: 'custom', noteTemplate: '[post_text]', frontmatterTemplate: 'author: "[author_name]"' });
	assert.equal(h.renderFileName(p, when, noUrl), 'Hello world (123456789).md');
	assert.equal(h.renderFileName(p, when, { ...noUrl, labels: { ...noUrl.labels, fileName: '[post_id] [author_name]' } }), '123456789 Alice.md');
	assert.equal(h.renderFileName(p, when, h.normalizeSettings({ labels: { fileName: '[author_screen_name] - [post_text:5]' } })), 'alice - Hello….md');
	assert.equal(h.renderFileName(p, when, h.normalizeSettings({ labels: { fileName: '[title]' } })), 'Post by Alice.md');
});

test('template editor edits labels with live preview and saves them', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); let closed = 0;
	const container = new h.Element(), editor = new h.TemplateEditor(h.app, plugin, container, () => { closed++; }); editor.load(); await editor.refreshPreview();
	await h.widgets.find(w => w.setting === '[title] variable').input('Saved from [author_name]'); await h.widgets.find(w => w.setting === 'Note title').input('[title]'); await editor.refreshPreview();
	assert.equal(container.querySelectorAll('.x-clipper-template-file-name')[0].text, 'Note title: Saved from Example Author'); assert.equal(plugin.settings.labels.title, 'Post by [author_name]');
	await editor.save(); assert.equal(plugin.settings.labels.title, 'Saved from [author_name]'); assert.equal(plugin.settings.templateMode, 'default'); assert.equal(closed, 1);
});

test('variable picker documents every variable once and inserts into the focused editor', async () => {
	const h = harness();
	const listed = h.VARIABLE_GROUPS.flatMap(group => group.variables.map(([name]) => name));
	assert.deepEqual([...listed].sort(), [...h.DATA_VARIABLES, ...h.DISPLAY_VARIABLES].sort());
	const plugin = new h.Plugin(); await plugin.loadSettings();
	const editor = new h.TemplateEditor(h.app, plugin, new h.Element(), () => {}); editor.load();
	const body = h.widgets.find(w => w.setting === 'Markdown body'), yaml = h.widgets.find(w => w.setting === 'YAML frontmatter');
	editor.insertVariable('likes'); assert(body.value.endsWith('[thread][/if][likes]'));
	yaml.inputEl.events.focus(); editor.insertVariable('author_description'); editor.insertVariable('author_followers');
	assert(yaml.value.endsWith('cover: "[cover]"\nauthor_description: "[author_description]"\nauthor_followers: "[author_followers]"'));
	const before = yaml.value; editor.insertVariable('date_posted'); assert.equal(yaml.value, before); assert.match(h.notices.at(-1), /already has a date_posted/);
	editor.insertVariable('stats_line'); assert(body.value.endsWith('[likes][stats_line]')); assert.match(h.notices.at(-1), /Markdown body only/);
	await editor.refreshPreview(); await editor.save();
	assert(plugin.settings.frontmatterTemplate.includes('author_followers: "[author_followers]"')); assert.equal(plugin.settings.templateMode, 'custom');
});

test('line breaks in the post become single spaces in the note title', () => {
	const h = harness(), when = new Date('2026-01-01T12:00:00Z'), settings = h.normalizeSettings();
	assert.equal(h.renderFileName(post({ text: 'First line\nSecond line\r\n\r\n  Third\t\tline' }), when, settings), 'First line Second line Third line.md');
	const titled = h.normalizeSettings({ labels: { title: '[post_text:40]' } });
	assert.equal(h.renderTitle(post({ text: 'One\n\nTwo   three' }), when, titled), 'One Two three');
});

test('the template editor recommends the properties X Clipper reads back', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings();
	assert.deepEqual(plain(h.missingPluginProperties(h.DEFAULT_FRONTMATTER_TEMPLATE)), []);
	assert.deepEqual(plain(h.missingPluginProperties('title: "[title]"\n  "tags": "[tags]"\npost_url_copy: x').map(p => p.name)), ['post_url', 'date_saved', 'date_posted', 'thread_count', 'cover']);
	const container = new h.Element(), editor = new h.TemplateEditor(h.app, plugin, container, () => {}); editor.load(); await editor.refreshPreview();
	const note = () => container.querySelectorAll('.x-clipper-template-properties')[0];
	const list = () => note().querySelectorAll('.x-clipper-template-missing')[0];
	const items = () => (list()?.children ?? []).map(li => li.children.map(c => c.text).join('') + li.text);
	assert.equal(note().children[0].text, 'Keep post_url, tags, date_saved for X Clipper to work well; date_posted, thread_count, cover are recommended.');
	assert.deepEqual(items(), []);
	await h.widgets.find(w => w.setting === 'YAML frontmatter').input('tags: "[tags]"\npost_url: "[post_url]"\ncover: "[cover]"');
	assert.deepEqual(items().map(text => text.split(':')[0]), ['date_saved is missing', 'date_posted is missing (recommended)', 'thread_count is missing (recommended)']);
	assert.equal(list().children[0].classes.has('mod-warning'), true); assert.equal(list().children[1].classes.has('mod-warning'), false);
	// Saving warns about the essential ones.
	await editor.refreshPreview(); await editor.save();
	assert.match(h.notices.at(-1), /^Template saved without date_saved\. X Clipper uses this property/);
});
