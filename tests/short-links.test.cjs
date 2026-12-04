const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post } = require('./helpers.cjs');

const page = target => `<head><noscript><META http-equiv="refresh" content="0;URL=${target}"></noscript><title>${target}</title></head>`;

test('t.co targets are read from the refresh page or a redirect, and validated', () => {
	const h = harness();
	assert.deepEqual(plain(h.findShortLinks(post({ text: 'a https://t.co/AbC123 b https://t.co/AbC123 https://example.com', quoteText: 'q http://t.co/Zz9' }))), ['https://t.co/AbC123', 'http://t.co/Zz9']);
	assert.equal(h.shortLinkTarget({ status: 200, headers: {}, text: page('https://example.com/a?b=1&amp;c=2') }), 'https://example.com/a?b=1&c=2');
	assert.equal(h.shortLinkTarget({ status: 301, headers: { Location: 'https://example.com/x' }, text: '' }), 'https://example.com/x');
	for (const response of [{ status: 200, headers: {}, text: page('javascript:alert(1)') }, { status: 200, headers: {}, text: page('https://t.co/loop') }, { status: 404, headers: {}, text: page('https://example.com') }, { status: 200, headers: {}, text: '<html>destination site</html>' }])
		assert.equal(h.shortLinkTarget(response), undefined);
});

test('expansion replaces resolved links and keeps the others', async () => {
	const h = harness(), calls = [];
	const result = await h.expandShortLinks(post({ text: 'see https://t.co/good and https://t.co/bad', quoteText: 'https://t.co/good' }), ['https://t.co/good', 'https://t.co/bad'], async url => {
		calls.push(url); if (url.endsWith('bad')) throw Error('offline'); return { status: 200, headers: {}, text: page('https://example.com/full_path') };
	});
	assert.equal(result.expanded, 1); assert.equal(result.post.text, 'see https://example.com/full_path and https://t.co/bad'); assert.equal(result.post.quoteText, 'https://example.com/full_path');
	assert.deepEqual(calls, ['https://t.co/good', 'https://t.co/bad']);
});

async function clip(h, plugin) {
	const requests = [];
	h.setRequest(async ({ url }) => {
		requests.push(url);
		if (url.startsWith('https://t.co/')) return { status: 200, headers: {}, text: page('https://example.com/article') };
		return { status: 200, json: { tweet: { id: '7', text: 'Read https://t.co/Abc', author: { name: 'Alice', screen_name: 'alice' } } } };
	});
	await plugin.clipPost('https://x.com/alice/status/7', false, '');
	const saved = [...h.files.values()].find(f => f.path?.startsWith('X Posts/') && f.path.endsWith('.md'));
	return { requests, content: saved.content };
}

test('ask mode only contacts t.co after approval and can remember the choice', async () => {
	let h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); let asked = 0;
	plugin.askToExpandShortLinks = async count => { asked = count; return { expand: false, remember: false }; };
	let result = await clip(h, plugin);
	assert.equal(asked, 1); assert(!result.requests.some(u => u.includes('t.co'))); assert(result.content.includes('<https://t.co/Abc>')); assert.equal(plugin.settings.expandShortLinks, 'ask');

	h = harness(); plugin = new h.Plugin(); await plugin.loadSettings();
	plugin.askToExpandShortLinks = async () => ({ expand: true, remember: true });
	result = await clip(h, plugin);
	assert(result.requests.includes('https://t.co/Abc')); assert(result.content.includes('<https://example.com/article>')); assert.equal(plugin.settings.expandShortLinks, 'always');
	assert.match(h.notices.at(-3) + h.notices.join('|'), /Expanded 1 of 1 t\.co link/);
});

test('a batch asks about t.co links once and applies the answer to every post', async () => {
	for (const expand of [true, false]) {
		const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); const asked = []; const requests = [];
		plugin.askToExpandShortLinks = async (count, inBatch) => { asked.push(inBatch); return { expand, remember: false }; };
		h.setRequest(async ({ url }) => {
			requests.push(url);
			if (url.startsWith('https://t.co/')) return { status: 200, headers: {}, text: page('https://example.com/article') };
			const id = url.match(/(\d+)$/)[1];
			return { status: 200, json: { tweet: { id, text: `Read https://t.co/L${id}`, author: { name: 'Alice', screen_name: 'alice' } } } };
		});
		await plugin.clipPosts(['https://x.com/alice/status/7', 'https://x.com/alice/status/8', 'https://x.com/alice/status/9'], false, '');
		assert.deepEqual(asked, [true]); assert.equal(plugin.settings.expandShortLinks, 'ask');
		assert.equal(requests.filter(u => u.startsWith('https://t.co/')).length, expand ? 3 : 0);
		assert.equal(/Expanded 3 of 3 t\.co links/.test(h.notices.at(-1)), expand); assert(!h.notices.slice(0, -1).some(n => /^Expanded/.test(n)));
	}
});

test('always and never modes do not prompt', async () => {
	for (const mode of ['always', 'never']) {
		const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); plugin.settings.expandShortLinks = mode;
		plugin.askToExpandShortLinks = async () => { throw Error('should not ask'); };
		const result = await clip(h, plugin);
		assert.equal(result.content.includes('example.com/article'), mode === 'always'); assert.equal(result.requests.some(u => u.includes('t.co')), mode === 'always');
	}
	assert.equal(harness().normalizeSettings({ expandShortLinks: 'bogus' }).expandShortLinks, 'ask');
});

test('the prompt resolves with the chosen button, and closing keeps the links', async () => {
	const h = harness(), choices = [];
	let modal = new h.ShortLinkModal(h.app, 2, choice => choices.push(choice)); modal.open();
	await h.widgets.find(w => w.setting === 'Remember my choice').input(true);
	h.widgets.find(w => w.label === 'Expand links').click();
	modal = new h.ShortLinkModal(h.app, 1, choice => choices.push(choice)); modal.open(); modal.close();
	assert.deepEqual(plain(choices), [{ expand: true, remember: true }, { expand: false, remember: false }]);
});
