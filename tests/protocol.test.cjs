const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain } = require('./helpers.cjs');

test('protocol parameters accept a URL, shared text, tags and an open override', () => {
	const h = harness();
	assert.deepEqual(plain(h.parseProtocolClip({ url: 'https://x.com/someone/status/1234567890123456789' })), { url: 'https://x.com/someone/status/1234567890123456789', tags: '' });
	assert.equal(h.protocolPostUrl({ text: 'Worth reading (https://x.com/someone/status/1234567890123456789?s=20).' }), 'https://x.com/someone/status/1234567890123456789?s=20');
	assert.deepEqual(plain(h.parseProtocolClip({ url: 'https://x.com/a/status/1', tags: 'tools,#art', open: 'TRUE' })), { url: 'https://x.com/a/status/1', tags: 'tools #art', open: true });
	assert.equal(h.parseProtocolClip({ url: 'https://x.com/a/status/1', open: '0' }).open, false);
	for (const params of [{}, { url: 'https://example.com/not-x' }, { text: 'https://evilx.com/a/status/1' }]) assert.equal(h.parseProtocolClip(params), null);
});

test('with asking for tags off, protocol clips save directly and report failures as notices', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); plugin.settings.askTagsOnShare = false;
	h.setRequest(async ({ url }) => ({ status: 200, json: { tweet: { id: '7', text: 'Shared post', author: { name: 'Alice', screen_name: 'alice' } } } }));
	await plugin.clipFromProtocol({ text: 'look https://x.com/alice/status/7', tags: 'shared' });
	const saved = [...h.files.keys()].find(path => path.startsWith('X Posts/') && path.endsWith('.md'));
	assert(saved); assert.deepEqual(h.frontmatter(h.files.get(saved).content).tags, ['shared']);
	await plugin.clipFromProtocol({ url: 'nope' }); assert.match(h.notices.at(-1), /no valid X post URL/);
	await plugin.clipFromProtocol({ url: 'https://x.com/alice/status/8', tags: '#123' }); assert.match(h.notices.at(-1), /Could not save post: Invalid tag/);
});

test('a shared post asks for tags first, by default: Confirm, Skip or close', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings();
	assert.equal(plugin.settings.askTagsOnShare, true);
	assert.equal(h.normalizeSettings({}).askTagsOnShare, true); assert.equal(h.normalizeSettings({ askTagsOnShare: false }).askTagsOnShare, false);
	plugin.settings.lastManualTags = ['reading'];
	const clips = []; plugin.clipPost = async (url, open, tags, thread) => { clips.push({ url, tags, thread }); };
	let dialog; h.ShareTagsModal.prototype.onOpen = function () { dialog = this; };
	const field = () => h.widgets.filter(w => w.setting === 'Tags').at(-1);
	const button = label => h.widgets.filter(w => w.label === label).at(-1);
	const tick = () => new Promise(resolve => setTimeout(resolve, 0));
	// Confirm: the typed tags, with the link's own; the field starts empty, with the recent tags under it.
	let shared = plugin.clipFromProtocol({ text: 'look https://x.com/alice/status/7', tags: 'inbox', thread: 'false' }); await tick();
	assert.equal(field().value, ''); assert.equal(clips.length, 0);
	assert(dialog.contentEl.querySelectorAll('.x-post-saver-tag-btn').some(b => b.text === '#reading'));
	assert(!h.widgets.some(w => w.setting === 'Post URLs' || w.setting === 'Clip whole thread'));
	await field().input('#bad tag!'); await button('Confirm').click(); assert(!dialog.closed); assert.equal(clips.length, 0);
	await field().input('#art'); await button('Confirm').click(); await shared;
	assert.deepEqual(plain(clips.at(-1)), { url: 'https://x.com/alice/status/7', tags: 'inbox #art', thread: false });
	// Skip: saved without tags.
	shared = plugin.clipFromProtocol({ url: 'https://x.com/alice/status/8' }); await tick();
	await button('Skip').click(); await shared;
	assert.equal(clips.at(-1).tags, '');
	// Cancel, or a close: nothing is saved.
	shared = plugin.clipFromProtocol({ url: 'https://x.com/alice/status/9' }); await tick();
	await button('Cancel').click(); await shared;
	assert(dialog.closed); assert.equal(clips.length, 2);
	shared = plugin.clipFromProtocol({ url: 'https://x.com/alice/status/10' }); await tick();
	dialog.close(); await shared;
	assert.equal(clips.length, 2);
});
