const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post, note } = require('./helpers.cjs');

test('labels default to the previous text and are normalized safely', () => {
	const h = harness(), settings = h.normalizeSettings();
	assert.deepEqual(plain(settings.labels), plain(h.DEFAULT_LABELS)); assert.equal(settings.fileNameTextLength, 20);
	const custom = h.normalizeSettings({ labels: { title: '  ', author: '', saved: 'Clipped\non', image: 5 }, fileNameTextLength: 999 });
	assert.equal(custom.labels.title, 'Post by [author_name]'); assert.equal(custom.labels.author, ''); assert.equal(custom.labels.saved, 'Clipped on'); assert.equal(custom.labels.image, 'Image'); assert.equal(custom.fileNameTextLength, 20);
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

test('file name format always keeps the post ID and respects the text length', () => {
	const h = harness(), when = new Date('2026-01-01T12:00:00Z');
	const p = post({ text: 'A long post about #tools and more', authorName: 'Ali/ce' });
	assert.equal(h.renderFileName(p, when, h.normalizeSettings()), 'Alice - A long post about to (123456789).md');
	assert.equal(h.renderFileName(p, when, h.normalizeSettings({ labels: { fileName: '[author_screen_name] [post_text]' }, fileNameTextLength: 6 })), 'alice A long (123456789).md');
	assert.equal(h.renderFileName(p, when, h.normalizeSettings({ labels: { fileName: '[title]' } })), 'Post by Alice (123456789).md');
	assert.equal(h.renderFileName({ ...p, articleTitle: 'Big: Ideas?' }, when, h.normalizeSettings()), 'Alice - Big Ideas (123456789).md');
});

test('template editor edits labels with live preview and saves them', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); let closed = 0;
	const container = new h.Element(), editor = new h.TemplateEditor(h.app, plugin, container, () => { closed++; }); editor.load(); await editor.refreshPreview();
	await h.widgets.find(w => w.setting === 'Title').input('Saved from [author_name]'); await h.widgets.find(w => w.setting === 'File name').input('[title]'); await editor.refreshPreview();
	assert.equal(container.querySelectorAll('.x-clipper-template-file-name')[0].text, 'File name: Saved from Example Author (123456789).md'); assert.equal(plugin.settings.labels.title, 'Post by [author_name]');
	await editor.save(); assert.equal(plugin.settings.labels.title, 'Saved from [author_name]'); assert.equal(plugin.settings.templateMode, 'default'); assert.equal(closed, 1);
});

test('variable picker documents every variable once and inserts into the focused editor', async () => {
	const h = harness();
	const listed = h.VARIABLE_GROUPS.flatMap(group => group.variables.map(([name]) => name));
	assert.deepEqual([...listed].sort(), [...h.DATA_VARIABLES, ...h.DISPLAY_VARIABLES].sort());
	const plugin = new h.Plugin(); await plugin.loadSettings();
	const editor = new h.TemplateEditor(h.app, plugin, new h.Element(), () => {}); editor.load();
	const body = h.widgets.find(w => w.setting === 'Markdown body'), yaml = h.widgets.find(w => w.setting === 'YAML frontmatter');
	editor.insertVariable('likes'); assert(body.value.endsWith('[community_note_block][/if][likes]'));
	yaml.inputEl.events.focus(); editor.insertVariable('author_description'); editor.insertVariable('author_followers');
	assert(yaml.value.endsWith('video_count: "[video_count]"\nauthor_description: "[author_description]"\nauthor_followers: "[author_followers]"'));
	const before = yaml.value; editor.insertVariable('date_posted'); assert.equal(yaml.value, before); assert.match(h.notices.at(-1), /already has a date_posted/);
	editor.insertVariable('stats_line'); assert(body.value.endsWith('[likes][stats_line]')); assert.match(h.notices.at(-1), /Markdown body only/);
	await editor.refreshPreview(); await editor.save();
	assert(plugin.settings.frontmatterTemplate.includes('author_followers: "[author_followers]"')); assert.equal(plugin.settings.templateMode, 'custom');
});
