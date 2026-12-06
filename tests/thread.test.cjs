const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain } = require('./helpers.cjs');

const author = { id: '7', name: 'Alice', screen_name: 'alice' };
const tweets = {
	1: { id: '1', url: 'https://x.com/alice/status/1', text: 'Thread start #one', author, created_timestamp: 1767225600, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/a.jpg' }] } },
	2: { id: '2', url: 'https://x.com/alice/status/2', text: 'Second part #two', author, created_timestamp: 1767225660, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/b.jpg' }] } },
	3: { id: '3', url: 'https://x.com/alice/status/3', text: 'Last part', author, created_timestamp: 1767225720, quote: { id: '9', url: 'https://x.com/carol/status/9', text: 'Quoted', author: { name: 'Carol', screen_name: 'carol' }, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/q.jpg' }] } } },
	9: { id: '9', url: 'https://x.com/carol/status/9', text: 'Quoted', author: { name: 'Carol', screen_name: 'carol' }, created_timestamp: 1767225000, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/q.jpg' }] } },
	5: { id: '5', url: 'https://x.com/alice/status/5', text: 'On its own', author, created_timestamp: 1767225600 },
};
function api(h, { failThread = false, seen = [] } = {}) {
	h.setRequest(async ({ url }) => {
		seen.push(url);
		const thread = url.match(/\/2\/thread\/(\d+)$/);
		if (thread) {
			if (failThread) return { status: 500, json: {} };
			const ids = thread[1] === '5' ? ['5'] : ['1', '2', '3'];
			// A reply by someone else is not part of the author's thread.
			return { status: 200, json: { code: 200, status: tweets[thread[1]], thread: [...ids.map(id => tweets[id]), { id: '4', author: { id: '8', screen_name: 'bob' } }] } };
		}
		const id = url.match(/status\/(\d+)$/)?.[1];
		if (id) return tweets[id] ? { status: 200, json: { code: 200, tweet: tweets[id] } } : { status: 404, json: {} };
		return { status: 200, headers: { 'Content-Type': 'image/jpeg' }, arrayBuffer: new ArrayBuffer(4) };
	});
}
const notes = h => h.vault.getMarkdownFiles();

test('a thread is saved in one note from any of its posts, with a dot between posts', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.settings.tagsFromHashtags = true; api(h);
	await plugin.clipPost('https://x.com/alice/status/2', false, '', true);
	assert.equal(notes(h).filter(f => !f.path.includes('quoted/')).length, 1);
	const file = notes(h).find(f => !f.path.includes('quoted/'));
	assert.equal(file.path, 'Saved/X/Thread start one.md');
	const fm = h.frontmatter(file.content);
	assert.equal(fm.post_url, 'https://x.com/alice/status/1'); assert.equal(fm.thread_count, 3); assert.equal(fm.image_count, 2);
	assert.equal(notes(h).filter(f => f.path.includes('quoted/')).length, 1);
	assert.deepEqual(plain(fm.tags), ['one', 'two']);
	assert.equal(fm.cover, '[[Saved/X/attachments/post_1_image_1.jpg]]');
	const body = file.content.slice(file.content.indexOf('\n---\n') + 5);
	assert.equal(body.split('\n').filter(line => line.startsWith('> [!x-clipper-author]')).length, 1, 'one author header');
	const order = ['Thread start', 'post_1_image_1.jpg', h.THREAD_SEPARATOR, 'Second part', 'post_2_image_1.jpg', h.THREAD_SEPARATOR, 'Last part', '![[Saved/X/quoted/Quoted]]'];
	let at = -1; for (const part of order) { const next = body.indexOf(part, at + 1); assert(next > at, part); at = next; }
	// The reply's quoted post has its own note, with its media in quoted/attachments.
	const quoted = h.files.get('Saved/X/quoted/Quoted.md');
	assert(quoted && quoted.content.includes('![[Saved/X/quoted/attachments/post_9_image_1.jpg]]'));
	assert(!body.includes('[!x-clipper-quote]')); assert(![...h.files.keys()].some(p => p.startsWith('Saved/X/attachments/post_3_')));
	assert.equal(h.notices.at(-1), 'Thread of 3 posts saved. Media: 2 downloaded.');
	// Clipping another post of the same thread finds the same note.
	await plugin.clipPost('https://x.com/alice/status/3', false, '', true);
	assert.equal(notes(h).filter(f => !f.path.includes('quoted/')).length, 1); assert.match(h.notices.at(-1), /kept unchanged/);
});

test('without the toggle, or outside a thread, a post is saved alone; a thread failure falls back', async () => {
	let h = harness(), plugin = new h.Plugin(), seen = []; plugin.settings.copyPathToClipboard = false; api(h, { seen });
	await plugin.clipPost('https://x.com/alice/status/2', false, '');
	assert(!seen.some(u => u.includes('/2/thread/'))); assert(notes(h)[0].content.includes('Second part') && !notes(h)[0].content.includes('Thread start'));
	await plugin.clipPost('https://x.com/alice/status/5', false, '', true);
	const alone = notes(h).find(f => f.content.includes('On its own'));
	assert(!alone.content.includes(h.THREAD_SEPARATOR)); assert.equal(h.frontmatter(alone.content).thread_count, undefined);
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; api(h, { failThread: true });
	await plugin.clipPost('https://x.com/alice/status/2', false, '', true);
	assert(h.notices.some(n => /Could not get the thread/.test(n))); assert.equal(notes(h).length, 1);
	assert.match(h.frontmatter(notes(h)[0].content).errors[0], /^Thread not loaded, only this post saved: /);
});

test('in a batch, two links of the same thread give one note; updating rewrites the thread', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; api(h);
	const failed = await plugin.clipPosts(['https://x.com/alice/status/1', 'https://x.com/alice/status/3', 'https://x.com/alice/status/5'], false, '', undefined, true);
	assert.deepEqual(plain(failed), []);
	assert.equal(notes(h).filter(f => !f.path.includes('quoted/')).length, 2);
	assert.equal(h.notices.at(-1), 'Saved 2 of 2 posts. 1 link was part of a thread already in the batch.');
	tweets[2].text = 'Second part, edited';
	plugin.askToUpdateExisting = async () => true;
	await plugin.clipPost('https://x.com/alice/status/2', false, '', true);
	const file = notes(h).find(f => f.content.includes('Thread start'));
	assert(file.content.includes('Second part, edited')); assert.match(h.notices.at(-1), /^Thread of 3 posts updated\./);
	assert(!h.operations.some(op => op[0] === 'binary' && /_1\.jpg$/.test(op[1]) && /image_1_1/.test(op[1])), 'media overwritten in place');
	tweets[2].text = 'Second part #two';
});

test('thread IDs keep the author\'s posts in order; the dialog toggle follows the setting', async () => {
	const h = harness();
	const ids = await h.fetchThreadIds({ screenName: 'alice', statusId: '2' }, async () => ({ status: 200, json: { code: 200, status: tweets[2], thread: [tweets[1], tweets[2], { id: '4', author: { id: '8' } }, tweets[3]] } }));
	assert.deepEqual(plain(ids), ['1', '2', '3']);
	await assert.rejects(h.fetchThreadIds({ screenName: 'alice', statusId: '2' }, async () => ({ status: 404, json: { code: 404 } })), /404/);
	for (const initial of [false, true]) {
		const calls = []; new h.ClipPostModal(h.app, request => { calls.push(request); }, false, [], initial);
		const toggle = h.widgets.filter(w => w.setting === 'Clip whole thread').at(-1); assert.equal(toggle.value, initial);
		await toggle.input(!initial);
		await h.widgets.filter(w => w.kind === 'text' && !w.setting).at(-1).input('https://x.com/a/status/1');
		await h.widgets.filter(w => w.label === 'Clip post').at(-1).click();
		assert.equal(calls[0].thread, !initial);
	}
	assert.equal(h.parseProtocolClip({ url: 'https://x.com/a/status/1', thread: 'true' }).thread, true);
	assert.equal(h.parseProtocolClip({ url: 'https://x.com/a/status/1' }).thread, undefined);
});

test('a reply quoting an earlier post of the same thread keeps it as a card', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; api(h);
	const original = tweets[2].quote;
	tweets[2].quote = { id: '1', url: 'https://x.com/alice/status/1', text: 'Thread start #one', author };
	try {
		await plugin.clipPost('https://x.com/alice/status/1', false, '', true);
		const file = notes(h).find(f => f.content.includes('Thread start') && !f.path.includes('quoted/'));
		const second = file.content.slice(file.content.indexOf('Second part'), file.content.indexOf('Last part'));
		assert(second.includes('[!x-clipper-quote]'), second);
		assert(!notes(h).some(f => f.path.includes('quoted/') && f.content.includes('Thread start')));
	} finally { tweets[2].quote = original; }
});

test('threads are clipped whole by default; a saved choice is kept', () => {
	const h = harness();
	assert.equal(h.normalizeSettings({}).clipThreads, true);
	assert.equal(h.normalizeSettings({ clipThreads: false }).clipThreads, false);
});
