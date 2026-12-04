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

test('protocol clips save directly and report failures as notices', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings();
	h.setRequest(async ({ url }) => ({ status: 200, json: { tweet: { id: '7', text: 'Shared post', author: { name: 'Alice', screen_name: 'alice' } } } }));
	await plugin.clipFromProtocol({ text: 'look https://x.com/alice/status/7', tags: 'shared' });
	const saved = [...h.files.keys()].find(path => path.startsWith('X Posts/') && path.endsWith('.md'));
	assert(saved); assert.deepEqual(h.frontmatter(h.files.get(saved).content).tags, ['shared']);
	await plugin.clipFromProtocol({ url: 'nope' }); assert.match(h.notices.at(-1), /no valid X post URL/);
	await plugin.clipFromProtocol({ url: 'https://x.com/alice/status/8', tags: '#123' }); assert.match(h.notices.at(-1), /Could not save post: Invalid tag/);
});
