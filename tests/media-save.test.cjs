const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post, note } = require('./helpers.cjs');
const sourceMedia = [
	{ kind: 'image', sourceUrl: 'https://pbs.twimg.com/media/a.jpg', index: 1 },
	{ kind: 'video', sourceUrl: 'https://video.twimg.com/a.mp4', index: 2 },
];
const response = type => ({ status: 200, headers: { 'Content-Type': type }, arrayBuffer: new ArrayBuffer(4) });

for (const images of [true, false]) for (const videos of [true, false]) for (const mode of ['omit', 'links', 'remote']) {
	test(`media policy images=${images} videos=${videos} mode=${mode}`, async () => {
		const h = harness(), plugin = new h.Plugin();
		const settings = h.normalizeSettings({ downloadImages: images, downloadVideos: videos, skippedMediaMode: mode });
		const calls = [], folders = [];
		const result = await h.downloadMedia(post({ media: sourceMedia }), settings, h.vault, path => plugin.ensureFolderExists(path, folders), { request: async url => { calls.push(url); return response(url.includes('.mp4') ? 'video/mp4' : 'image/jpeg'); } });
		assert.equal(calls.length, Number(images) + Number(videos));
		assert.equal(result.createdFiles.length, calls.length);
		assert.equal(folders.length, calls.length ? 3 : 0, 'Saved, Saved/X and attachments');
		const output = h.renderNote(note(post({ media: sourceMedia }), { media: result.items }), settings);
		assert.equal(output.includes('![[Saved/X/attachments/post_'), images || videos);
		if (!images) { assert.equal(output.includes('https://pbs.twimg.com'), mode !== 'omit'); assert.equal(output.includes('![Image'), mode === 'remote'); }
		if (!videos) { assert.equal(output.includes('https://video.twimg.com'), mode !== 'omit'); assert(!output.includes('![Video')); }
		for (const item of result.items) if (item.status === 'skipped') assert.equal(item.localPath, undefined);
	});
}

test('HTML, empty media and untrusted URLs never create an attachments directory', async () => {
	for (const kind of ['html', 'empty', 'host']) {
		const h = harness(), plugin = new h.Plugin(), folders = [];
		let calls = 0;
		const media = [{ ...sourceMedia[0], sourceUrl: kind === 'host' ? 'https://evil.test/a.jpg' : sourceMedia[0].sourceUrl }];
		const result = await h.downloadMedia(post({ media }), h.normalizeSettings(), h.vault, path => plugin.ensureFolderExists(path, folders), { request: async () => { calls++; return kind === 'html' ? response('text/html') : { ...response('image/jpeg'), arrayBuffer: new ArrayBuffer(0) }; } });
		assert.equal(result.items[0].status, 'failed'); assert.equal(result.createdFiles.length, 0); assert.equal(folders.length, 0);
		if (kind === 'host') assert.equal(calls, 0);
	}
});

function api(h, payload) {
	h.setRequest(async ({ url }) => {
		if (url.includes('api.fxtwitter')) return { status: 200, json: { tweet: { id: payload.id, text: payload.text, author: { name: payload.authorName, screen_name: payload.authorScreenName }, media: { all: payload.media.map(item => ({ type: item.kind === 'image' ? 'photo' : 'video', url: item.sourceUrl })) } } } };
		return response(url.includes('.mp4') ? 'video/mp4' : 'image/jpeg');
	});
}
function notes(h) { return h.vault.getMarkdownFiles(); }

test('different posts sharing the same author and preview never overwrite; repeated saves keep edits', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	const first = post({ text: 'abcdefghijklmnopqrst first', media: sourceMedia }); api(h, first);
	await plugin.clipPost(first.url, false, '#one');
	const file = notes(h)[0]; file.content += '\nMY EDIT';
	const binaries = h.operations.filter(op => op[0] === 'binary').length;
	await plugin.clipPost(first.url, false, '#two');
	assert(file.content.endsWith('MY EDIT')); assert.equal(notes(h).length, 1); assert.equal(h.operations.filter(op => op[0] === 'binary').length, binaries);
	const second = post({ id: '999', url: 'https://x.com/alice/status/999', text: 'abcdefghijklmnopqrst second' }); api(h, second);
	await plugin.clipPost(second.url, false, '');
	assert.equal(notes(h).length, 2); assert(file.content.endsWith('MY EDIT'));
});

test('legacy notes are found by canonical ID without downloads or replacement', async () => {
	const h = harness(), plugin = new h.Plugin();
	await plugin.ensureFolderExists('Saved/X', []);
	const old = await h.vault.create('Saved/X/Old custom filename.md', '---\npost_url: "https://twitter.com/alice/status/123456789"\n---\nMy content');
	api(h, post({ media: sourceMedia }));
	await plugin.clipPost(post().url, false, '');
	assert.equal(notes(h).length, 1); assert(old.content.endsWith('My content')); assert(!h.operations.some(op => op[0] === 'binary'));
});

test('root folder saving, empty tag history and post-processing failures remain successful', async () => {
	const h = harness(), plugin = new h.Plugin();
	plugin.settings.postsFolder = ''; plugin.settings.lastManualTags = ['old'];
	h.clipboard.writeText = async () => { throw Error('denied'); }; h.app.failOpen = true; plugin.failSettings = true;
	api(h, post({ text: 'No hashtag' }));
	await plugin.clipPost(post().url, true, '');
	assert.equal(notes(h).length, 1); assert.equal(notes(h)[0].parent.path, '/'); assert.deepEqual(plain(plugin.settings.lastManualTags), []);
	assert(h.notices.some(n => n.includes('could not be copied'))); assert(h.notices.some(n => n.includes('could not be opened'))); assert(h.notices.some(n => n.includes('history could not')));
});

test('fully disabled media saves a note without media requests, binaries or attachments', async () => {
	const h = harness(), plugin = new h.Plugin();
	plugin.settings = h.normalizeSettings({ downloadImages: false, downloadVideos: false });
	let mediaCalls = 0;
	h.setRequest(async ({ url }) => { if (!url.includes('api.fxtwitter')) { mediaCalls++; throw Error('should not download'); } return { status: 200, json: { tweet: { text: 'hello', media: { photos: [{ url: sourceMedia[0].sourceUrl }], videos: [{ url: sourceMedia[1].sourceUrl }] } } } }; });
	await plugin.clipPost(post().url, false, '#tag');
	assert.equal(mediaCalls, 0); assert.equal(notes(h).length, 1); assert(!h.files.has('Saved/X/attachments')); assert(!notes(h)[0].content.includes('![['));
});

test('failed note writes clean up only newly created media and folders', async () => {
	const h = harness(), plugin = new h.Plugin();
	await plugin.ensureFolderExists('Saved/X/attachments', []);
	const existing = await h.vault.createBinary('Saved/X/attachments/keep.jpg', new ArrayBuffer(1));
	api(h, post({ media: sourceMedia })); h.vault.failNote = true;
	await assert.rejects(plugin.clipPost(post().url, false, ''), /disk full/);
	assert.equal(h.files.get(existing.path), existing); assert.equal(h.files.size, 5); assert.equal(notes(h).length, 0);
	h.vault.failNote = false; await plugin.clipPost(post().url, false, ''); assert.equal(notes(h).length, 1);
});

test('all failed binary writes leave text note and remove newly created empty attachments', async () => {
	const h = harness(), plugin = new h.Plugin(); api(h, post({ media: sourceMedia })); h.vault.failBinary = true;
	await plugin.clipPost(post().url, false, '');
	assert.equal(notes(h).length, 1); assert(!h.files.has('Saved/X/attachments')); assert(!notes(h)[0].content.includes('![[')); assert(notes(h)[0].content.includes('download failed'));
});

test('a file occupying the posts folder fails before media requests', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.ensureFolderExists('Saved', []); const blocker = h.insert(new h.TFile('Saved/X', 'do not delete'));
	api(h, post({ media: sourceMedia }));
	await assert.rejects(plugin.clipPost(post().url, false, ''), /file already occupies/);
	assert.equal(h.files.get('Saved/X'), blocker); assert(!h.operations.some(op => op[0] === 'binary'));
});

test('invalid saved templates fall back without overwriting their source', async () => {
	const h = harness(), plugin = new h.Plugin();
	plugin.settings = h.normalizeSettings({ templateMode: 'custom', noteTemplate: '{{unknown}}' }); api(h, post());
	await plugin.clipPost(post().url, false, '');
	assert.equal(plugin.settings.noteTemplate, '{{unknown}}'); assert(notes(h)[0].content.includes('> [!x-clipper-author]')); assert(h.notices.some(n => n.includes('using the default')));
});

test('a settings snapshot keeps media policy stable while the request is pending', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.downloadImages = false;
	let release; const pending = new Promise(resolve => { release = resolve; }); let calls = 0;
	h.setRequest(async () => { calls++; await pending; return { status: 200, json: { tweet: { text: 'hello', media: { photos: [{ url: sourceMedia[0].sourceUrl }] } } } }; });
	const save = plugin.clipPost(post().url, false, '');
	await assert.rejects(plugin.clipPost(post().url, false, ''), /already/);
	plugin.settings.downloadImages = true; release(); await save;
	assert.equal(calls, 1); assert(!h.files.has('Saved/X/attachments'));
});

test('existing media filenames are never overwritten', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.ensureFolderExists('Saved/X/attachments', []);
	const old = await h.vault.createBinary('Saved/X/attachments/post_123456789_image_1.jpg', new ArrayBuffer(99));
	api(h, post({ media: [sourceMedia[0]] })); await plugin.clipPost(post().url, false, '');
	assert.equal(old.content.byteLength, 99); assert.equal(h.files.get(old.path), old);
	assert(notes(h)[0].content.includes('post_123456789_image_1_1.jpg'));
});

test('rollback removes newly created folders but keeps newly referenced attachments', async () => {
	const h = harness(), plugin = new h.Plugin(); api(h, post({ media: sourceMedia })); h.vault.failNote = true;
	await assert.rejects(plugin.clipPost(post().url, false, ''), /disk full/); assert.equal(h.files.size, 1);
	const create = h.vault.create;
	h.vault.create = async (...args) => {
		const binary = [...h.files.values()].find(file => file instanceof h.TFile && file.extension === 'jpg');
		h.app.metadataCache.resolvedLinks = { 'other.md': { [binary.path]: 1 } };
		return create(...args);
	};
	await assert.rejects(plugin.clipPost(post().url, false, ''), /disk full/);
	assert([...h.files.values()].some(file => file instanceof h.TFile && file.extension === 'jpg'));
	assert(![...h.files.values()].some(file => file instanceof h.TFile && file.extension === 'mp4'));
});

test('special MIME names cannot use inherited object properties as extensions', async () => {
	const h = harness(), plugin = new h.Plugin(), folders = [];
	const result = await h.downloadMedia(post({ media: [sourceMedia[0]] }), h.normalizeSettings(), h.vault, path => plugin.ensureFolderExists(path, folders), { request: async () => response('__proto__') });
	assert.equal(result.items[0].status, 'failed'); assert.equal(folders.length, 0);
});

function quoteApi(h, { failQuoted = false, seen = [] } = {}) {
	const quoted = { id: '40', url: 'https://x.com/carol/status/40', text: 'The original', author: { name: 'Carol', screen_name: 'carol' }, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/q.jpg' }] } };
	const tweets = {
		42: { id: '42', url: 'https://x.com/alice/status/42', text: 'My take', author: { name: 'Alice', screen_name: 'alice' }, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/a.jpg' }] }, quote: quoted },
		43: { id: '43', url: 'https://x.com/bob/status/43', text: 'Also this', author: { name: 'Bob', screen_name: 'bob' }, quote: quoted },
		40: quoted,
	};
	h.setRequest(async ({ url }) => {
		seen.push(url);
		const id = url.match(/status\/(\d+)/)?.[1];
		if (/api\.(fx|vx)twitter/.test(url)) return id === '40' && failQuoted ? { status: 500, json: {} } : { status: 200, json: { tweet: tweets[id] } };
		return response('image/jpeg');
	});
}

test('a quoted post is saved as its own note in "quoted" and embedded in the clipped note', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; quoteApi(h);
	await plugin.clipPost('https://x.com/alice/status/42', false, '#mine');
	const all = notes(h); assert.equal(all.length, 2);
	const quotedNote = all.find(f => f.parent.path === 'Saved/X/quoted'), main = all.find(f => f.parent.path === 'Saved/X');
	assert(quotedNote && main);
	assert(main.content.includes(`![[${quotedNote.path.slice(0, -3)}]]`), main.content);
	assert(!main.content.includes('[!x-clipper-quote]') && !main.content.includes('q.jpg'));
	assert(quotedNote.content.includes('The original') && quotedNote.content.includes('![[Saved/X/quoted/attachments/post_40_image_1.jpg]]'), quotedNote.content);
	assert(!quotedNote.content.includes('mine'), 'manual tags belong to the clipped post');
	const binaries = h.operations.filter(op => op[0] === 'binary').map(op => op[1]);
	assert.deepEqual(plain(binaries.sort()), ['Saved/X/attachments/post_42_image_1.jpg', 'Saved/X/quoted/attachments/post_40_image_1.jpg']);
	// Another post quoting the same post reuses its note.
	await plugin.clipPost('https://x.com/bob/status/43', false, '');
	assert.equal(notes(h).length, 3); assert.equal(notes(h).filter(f => f.parent.path === 'Saved/X/quoted').length, 1);
	assert(notes(h).find(f => f.content.includes('Also this')).content.includes(`![[${quotedNote.path.slice(0, -3)}]]`));
});

test('quoted notes can be turned off, and a failed quoted fetch keeps the quote inside the note', async () => {
	for (const mode of ['off', 'fail']) {
		const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
		if (mode === 'off') plugin.settings.saveQuotedPosts = false;
		quoteApi(h, { failQuoted: mode === 'fail' });
		await plugin.clipPost('https://x.com/alice/status/42', false, '');
		assert.equal(notes(h).length, 1); assert(!h.files.has('Saved/X/quoted'));
		const content = notes(h)[0].content;
		assert(content.includes('> [!x-clipper-quote]') && content.includes('![[Saved/X/attachments/post_42_image_2.jpg]]'), content);
		assert.equal(h.notices.some(n => n.includes('Could not fetch the quoted post')), mode === 'fail');
		const errors = h.frontmatter(content).errors;
		if (mode === 'fail') { assert.equal(errors.length, 1); assert.match(errors[0], /^Quoted post not loaded, kept inside the note: /); } else assert.equal(errors, undefined);
	}
});

test('clipping a post that was only quoted upgrades it: links move to the clip, the quoted copy is removed', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; quoteApi(h);
	await plugin.clipPost('https://x.com/alice/status/42', false, '');
	const quoted = notes(h).find(f => f.parent.path === 'Saved/X/quoted');
	const mine = await h.vault.create('My notes.md', `---\nsee: "[[${quoted.name.slice(0, -3)}]]"\n---\nRead [[${quoted.name.slice(0, -3)}|this]] and ![[${quoted.path.slice(0, -3)}#^b]]`);
	h.notices.length = 0;
	await plugin.clipPost('https://x.com/carol/status/40', false, '#keep');
	assert(h.notices.some(n => n.includes('upgraded to a full clip')), h.notices.join('\n'));
	assert(!h.files.has(quoted.path) && !h.files.has('Saved/X/quoted/attachments/post_40_image_1.jpg'));
	const clip = notes(h).find(f => f.content.includes('\npost_url: https://x.com/carol/status/40'));
	assert(clip.content.includes('keep') && h.files.has('Saved/X/attachments/post_40_image_1.jpg'));
	const target = clip.path.slice(0, -3);
	assert(notes(h).find(f => f.content.includes('My take')).content.includes(`![[${target}]]`));
	assert.equal(mine.content, `---\nsee: "[[${target}]]"\n---\nRead [[${target}|this]] and ![[${target}#^b]]`);
	// Later quotes of that post link the clip silently, without fetching it again.
	const seen = []; quoteApi(h, { seen });
	h.notices.length = 0;
	await plugin.clipPost('https://x.com/bob/status/43', false, '');
	assert(!seen.some(url => /status\/40/.test(url)), seen.join('\n')); assert(!h.notices.some(n => /quoted|upgrade/i.test(n)), h.notices.join('\n'));
	assert(notes(h).find(f => f.content.includes('Also this')).content.includes(`![[${target}]]`));
	assert(!notes(h).some(f => f.parent.path === 'Saved/X/quoted'));
});

test('a post both clipped and quoted (older notes) is merged into the clip when quoted again or clipped again', async () => {
	for (const via of ['quote', 'clip']) {
		const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; quoteApi(h);
		await plugin.ensureFolderExists('Saved/X/quoted/attachments', []);
		const clip = await h.vault.create('Saved/X/The original.md', '---\npost_url: "https://x.com/carol/status/40"\n---\nFull clip');
		const media = await h.vault.createBinary('Saved/X/quoted/attachments/post_40_image_1.jpg', new ArrayBuffer(1));
		const quoted = await h.vault.create('Saved/X/quoted/The original.md', '---\npost_url: "https://x.com/carol/status/40"\n---\n![[Saved/X/quoted/attachments/post_40_image_1.jpg]]');
		const old = await h.vault.create('Old.md', '![[Saved/X/quoted/The original]]');
		await plugin.clipPost(via === 'quote' ? 'https://x.com/bob/status/43' : 'https://x.com/carol/status/40', false, '');
		assert(!h.files.has(quoted.path) && !h.files.has(media.path));
		assert.equal(old.content, '![[Saved/X/The original]]'); assert.equal(h.files.get(clip.path), clip); assert(clip.content.endsWith('Full clip'));
		assert(h.notices.some(n => /replaced by the clipped note|upgraded to a full clip/.test(n)));
		if (via === 'quote') assert(notes(h).find(f => f.content.includes('Also this')).content.includes('![[Saved/X/The original]]'));
	}
});

test('quoted attachments still used elsewhere are kept when the quoted copy is removed', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; quoteApi(h);
	await plugin.clipPost('https://x.com/alice/status/42', false, '');
	await h.vault.create('Gallery.md', '![[Saved/X/quoted/attachments/post_40_image_1.jpg]]');
	await plugin.clipPost('https://x.com/carol/status/40', false, '');
	assert(!notes(h).some(f => f.parent.path === 'Saved/X/quoted'));
	// Links to the quoted copy's image move to the clip's copy, then the old file goes.
	assert.equal(h.files.get('Gallery.md').content, '![[Saved/X/attachments/post_40_image_1.jpg]]');
	assert(!h.files.has('Saved/X/quoted/attachments/post_40_image_1.jpg'));
	const take = notes(h).find(f => f.path.includes('My take'));
	assert.equal(h.frontmatter(take.content).cover, '[[Saved/X/attachments/post_42_image_1.jpg]]');
	// Without a copy in the clip (images not downloaded), the quoted file is kept.
	const h2 = harness(), plugin2 = new h2.Plugin(); plugin2.settings.copyPathToClipboard = false; quoteApi(h2);
	await plugin2.clipPost('https://x.com/alice/status/42', false, '');
	await h2.vault.create('Gallery.md', '![[Saved/X/quoted/attachments/post_40_image_1.jpg]]');
	plugin2.settings.downloadImages = false;
	await plugin2.clipPost('https://x.com/carol/status/40', false, '');
	assert(h2.files.has('Saved/X/quoted/attachments/post_40_image_1.jpg'));
	assert.equal(h2.files.get('Gallery.md').content, '![[Saved/X/quoted/attachments/post_40_image_1.jpg]]');
});

test('the cover property: article cover, else first image, else the quoted post\'s image', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; quoteApi(h);
	await plugin.clipPost('https://x.com/bob/status/43', false, '');
	const also = notes(h).find(f => f.path.includes('Also this'));
	assert.equal(h.frontmatter(also.content).cover, '[[Saved/X/quoted/attachments/post_40_image_1.jpg]]');
	const settings = h.normalizeSettings({});
	const p = post({ media: [{ kind: 'image', sourceUrl: 'https://pbs.twimg.com/media/a.jpg', index: 1 }, { kind: 'image', sourceUrl: 'https://pbs.twimg.com/media/c.jpg', index: 2, cover: true }] });
	assert.equal(h.noteCover({ post: p, media: [{ ...p.media[0], status: 'downloaded', localPath: 'Saved/X/attachments/a.jpg' }, { ...p.media[1], status: 'skipped' }] }, settings), 'https://pbs.twimg.com/media/c.jpg');
	assert.equal(h.noteCover({ post: p, media: [{ ...p.media[0], status: 'skipped' }] }, { ...settings, skippedMediaMode: 'omit' }), null);
	const video = post({ media: [{ kind: 'video', sourceUrl: 'https://video.twimg.com/v.mp4', index: 1 }] });
	assert.equal(h.noteCover({ post: video, media: [{ ...video.media[0], status: 'downloaded', localPath: 'v.mp4' }] }, settings), null);
	assert.equal(h.noteCover({ post: video, media: [], quoteCover: '[[q.jpg]]' }, settings), '[[q.jpg]]');
});

test('hashtags are ignored by default, and become tags when the setting is on', async () => {
	for (const enabled of [true, false]) {
		const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
		plugin.settings.tagsFromHashtags = enabled;
		api(h, post({ text: 'Shipping #tools today' }));
		await plugin.clipPost(post().url, false, '#mine');
		const fm = h.frontmatter(notes(h)[0].content);
		assert.deepEqual(plain(fm.tags), enabled ? ['mine', 'tools'] : ['mine']);
		assert(notes(h)[0].content.includes('Shipping \\#tools today'));
		assert.deepEqual(plain(plugin.settings.recentTagHistory.at(-1).auto), enabled ? ['tools'] : []);
	}
	const n = harness().normalizeSettings;
	assert.equal(n({}).tagsFromHashtags, false);
	assert.equal(n({ settingsVersion: 1, tagsFromHashtags: true }).tagsFromHashtags, true, 'a saved choice is kept');
});

test('in a batch, posts that quote each other or the same post share one note', async () => {
	for (const order of [['42', '40', '43'], ['40', '42', '43']]) {
		const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings(); quoteApi(h);
		const failed = await plugin.clipPosts(order.map(id => `https://x.com/x/status/${id}`), false, '');
		assert.deepEqual(plain(failed), []);
		const mdFiles = [...h.files.keys()].filter(p => p.endsWith('.md'));
		assert.equal(mdFiles.filter(p => p.startsWith('Saved/X/quoted/')).length, 0, order.join());
		const byId = id => mdFiles.find(p => new RegExp(`\npost_url: .*status/${id}\\b`).test(h.files.get(p).content));
		const original = byId('40');
		for (const id of ['42', '43']) {
			const note = h.files.get(byId(id));
			assert(note.content.includes(`![[${original.slice(0, -3)}]]`), `${order.join()} ${id}: ${note.content}`);
		}
	}
});

test('re-clipping a saved post can update it in place: same file, media overwritten, tags kept', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	api(h, post({ text: 'First version', media: sourceMedia }));
	await plugin.clipPost(post().url, false, '#one');
	const file = notes(h)[0], path = file.path; file.content += '\nMY EDIT';
	assert.equal(path, 'Saved/X/First version.md');
	assert.deepEqual(plain(h.frontmatter(file.content).tags), ['one']);
	// Skipping keeps the note as it is.
	await plugin.clipPost(post().url, false, '#two');
	assert(file.content.endsWith('MY EDIT')); assert.match(h.notices.at(-1), /kept unchanged/);
	// Updating replaces the content; the video is gone from the post now, so its file goes.
	let asked = 0; plugin.askToUpdateExisting = async (saved, inBatch) => { asked++; assert.equal(saved.map(f => f.path).join(), file.path); assert(!inBatch); return true; };
	api(h, post({ text: 'Second version', media: [sourceMedia[0]] }));
	const binaries = h.operations.filter(op => op[0] === 'binary').length;
	await h.vault.create('Reading list.md', 'See [[Saved/X/First version]]');
	await plugin.clipPost(post().url, false, '#two');
	// The note gets the new post text as its name, and links follow it.
	assert.equal(asked, 1); assert.equal(notes(h).length, 2); assert.equal(file.path, 'Saved/X/Second version.md');
	assert.equal(h.files.get('Saved/X/Second version.md'), file); assert(!h.files.has(path));
	assert.equal(h.files.get('Reading list.md').content, 'See [[Saved/X/Second version]]');
	assert(file.content.includes('Second version') && !file.content.includes('MY EDIT'));
	assert.deepEqual(plain(h.frontmatter(file.content).tags), ['one', 'two']);
	assert.equal(h.operations.filter(op => op[0] === 'binary').length, binaries, 'no new media files');
	assert(h.operations.some(op => op[0] === 'modifyBinary' && op[1] === 'Saved/X/attachments/post_123456789_image_1.jpg'));
	assert(!h.files.has('Saved/X/attachments/post_123456789_video_2.mp4'));
	assert(file.content.includes('![[Saved/X/attachments/post_123456789_image_1.jpg]]'));
	assert.match(h.notices.find(n => n.startsWith('Post updated')), /^Post updated\./);
	// Updating again with the same name keeps it; a name taken by another note gets a number.
	await plugin.clipPost(post().url, false, '');
	assert.equal(file.path, 'Saved/X/Second version.md');
	await h.vault.create('Saved/X/Third version.md', 'someone else');
	api(h, post({ text: 'Third version', media: [sourceMedia[0]] }));
	await plugin.clipPost(post().url, false, '');
	assert.equal(file.path, 'Saved/X/Third version 1.md');
});

test('in a batch, one answer updates or skips every saved post', async () => {
	for (const update of [true, false]) {
		const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
		const tweets = id => ({ id, text: `Post ${id} ${update ? 'v2' : 'v1'}`, author: { name: 'Alice', screen_name: 'alice' } });
		let version = 'v1';
		h.setRequest(async ({ url }) => { const id = url.match(/(\d+)$/)[1]; return { status: 200, json: { tweet: { ...tweets(id), text: `Post ${id} ${version}` } } }; });
		await plugin.clipPosts(['https://x.com/alice/status/1', 'https://x.com/alice/status/2'], false, '');
		version = 'v2'; const asked = [];
		plugin.askToUpdateExisting = async (saved, inBatch) => { asked.push(inBatch ? saved.length : -1); return update; };
		await plugin.clipPosts(['https://x.com/alice/status/1', 'https://x.com/alice/status/2', 'https://x.com/alice/status/3'], false, '');
		assert.deepEqual(asked, [2]);
		assert.equal(notes(h).length, 3);
		assert.equal(notes(h).filter(f => f.content.includes(' v2')).length, update ? 3 : 1);
		assert.equal(h.notices.at(-1), update ? 'Saved 1 of 3 posts. 2 updated.' : 'Saved 1 of 3 posts. 2 already saved, skipped.');
	}
});

test('the already-saved prompt names the notes, explains both choices and resolves with the button', () => {
	const h = harness();
	const texts = el => [el.text, ...el.children.flatMap(texts)].filter(Boolean);
	for (const [label, expected, notes, inBatch] of [['Update', true, ['A'], false], ['Skip', false, ['A'], false], ['Update all', true, ['A', 'B', 'C', 'D', 'E', 'F', 'G'], true], ['Skip all', false, ['A', 'B'], true], [null, false, ['A'], false]]) {
		let result; const modal = new h.ExistingPostModal(h.app, notes, inBatch, value => { result = value; }); modal.open();
		const shown = texts(modal.contentEl).join(' ');
		if (!inBatch) assert.match(shown, /This post is already saved as “A”\./);
		else { assert.match(shown, new RegExp(`${notes.length} posts in this batch are already saved`)); assert(shown.includes(notes.length > 5 ? 'and 2 more' : '“B”')); }
		assert.match(shown, /renames (it|each note) to match/); assert.match(shown, /Tags and links to (it|the notes) are kept; your edits are lost/); assert(!/Skip leaves/.test(shown));
		if (label) h.widgets.filter(w => w.label === label).at(-1).click(); else modal.close();
		assert.equal(result, expected);
	}
});

test('a post with only a video gets its thumbnail as cover, downloaded with the images', async () => {
	const video = { type: 'video', url: 'https://video.twimg.com/v.mp4', thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg' };
	const setup = (h, media) => h.setRequest(async ({ url }) => {
		if (url.includes('api.fxtwitter')) return { status: 200, json: { tweet: { id: '77', text: 'Video post', author: { name: 'Alice', screen_name: 'alice' }, media: { all: media } } } };
		return response(url.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
	});
	let h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; setup(h, [video]);
	await plugin.clipPost('https://x.com/alice/status/77', false, '');
	let fm = h.frontmatter(notes(h)[0].content);
	assert.equal(fm.cover, '[[Saved/X/attachments/post_77_video_1_thumb.jpg]]'); assert.equal(fm.image_count, undefined); assert.equal(fm.video_count, 1);
	assert(!notes(h)[0].content.includes('_thumb.jpg]]\n'), 'the thumbnail is not shown in the note body');
	assert(!notes(h)[0].content.slice(notes(h)[0].content.indexOf('\n---\n')).includes('_thumb'));
	// Images not downloaded: the thumbnail URL, or nothing with "omit".
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.settings.downloadImages = false; setup(h, [video]);
	await plugin.clipPost('https://x.com/alice/status/77', false, '');
	assert.equal(h.frontmatter(notes(h)[0].content).cover, video.thumbnail_url);
	assert(![...h.files.keys()].some(p => p.includes('_thumb')));
	// An image wins over the video, and no thumbnail is downloaded then.
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; setup(h, [video, { type: 'photo', url: 'https://pbs.twimg.com/media/p.jpg' }]);
	await plugin.clipPost('https://x.com/alice/status/77', false, '');
	fm = h.frontmatter(notes(h)[0].content);
	assert.equal(fm.cover, '[[Saved/X/attachments/post_77_image_2.jpg]]'); assert(![...h.files.keys()].some(p => p.includes('_thumb')));
	const settings = { ...h.normalizeSettings({}), downloadImages: false, skippedMediaMode: 'omit' };
	assert.equal(h.noteCover({ post: { media: [] }, media: [{ kind: 'video', sourceUrl: 'v', index: 1, status: 'skipped', thumbnailUrl: 't' }] }, settings), null);
});

test('a quoted video\'s thumbnail is the cover when the post has no media of its own', async () => {
	const quoted = { id: '78', url: 'https://x.com/carol/status/78', text: 'Quoted video', author: { name: 'Carol', screen_name: 'carol' }, media: { all: [{ type: 'video', url: 'https://video.twimg.com/q.mp4', thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/2/img/q.jpg' }] } };
	const setup = h => h.setRequest(async ({ url }) => {
		if (url.includes('api.fxtwitter') && url.endsWith('/79')) return { status: 200, json: { tweet: { id: '79', text: 'Look at this', author: { name: 'Alice', screen_name: 'alice' }, quote: quoted } } };
		if (url.includes('api.fxtwitter') && url.endsWith('/78')) return { status: 200, json: { tweet: quoted } };
		return response(url.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
	});
	// The quoted post's own note has the thumbnail as its cover, and the clip uses it.
	let h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; setup(h);
	await plugin.clipPost('https://x.com/alice/status/79', false, '');
	const clip = notes(h).find(f => !f.path.includes('quoted/')), copy = notes(h).find(f => f.path.includes('quoted/'));
	assert.equal(h.frontmatter(copy.content).cover, '[[Saved/X/quoted/attachments/post_78_video_1_thumb.jpg]]');
	assert.equal(h.frontmatter(clip.content).cover, '[[Saved/X/quoted/attachments/post_78_video_1_thumb.jpg]]');
	// A quote kept as a card: the thumbnail is downloaded with the clip's media.
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.settings.saveQuotedPosts = false; setup(h);
	await plugin.clipPost('https://x.com/alice/status/79', false, '');
	assert.equal(h.frontmatter(notes(h)[0].content).cover, '[[Saved/X/attachments/post_79_video_1_thumb.jpg]]');
});

test('videos are downloaded part by part and appended, so a large file is never held in memory whole', async () => {
	const h = harness(), plugin = new h.Plugin();
	const settings = h.normalizeSettings({ downloadImages: true, downloadVideos: true });
	const part = h.VIDEO_PART_BYTES, total = part * 2 + 5;
	const appended = [];
	h.vault.appendBinary = async (file, data) => { appended.push(data.byteLength); file.content = (file.content?.byteLength ?? 0) + data.byteLength; };
	const video = { kind: 'video', sourceUrl: 'https://video.twimg.com/a.mp4', index: 1 };
	const ranged = (fail) => { const asked = []; return { asked, request: async (url, headers) => {
		const [from, to] = headers.Range.match(/(\d+)-(\d+)/).slice(1).map(Number);
		asked.push(from);
		if (fail && from > 0) throw Error('network lost');
		const end = Math.min(to, total - 1);
		return { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${from}-${end}/${total}` }, arrayBuffer: new ArrayBuffer(end - from + 1) };
	} }; };
	const ok = ranged(false);
	const result = await h.downloadMedia(post({ media: [video] }), settings, h.vault, path => plugin.ensureFolderExists(path, []), { request: ok.request });
	assert.equal(result.items[0].status, 'downloaded');
	assert.equal(ok.asked.join(), `0,${part},${part * 2}`);
	assert.equal(appended.join(), `${part},5`);
	// A failed part removes the incomplete file; the note links the video instead.
	const broken = ranged(true);
	const failed = await h.downloadMedia(post({ id: '43', media: [video] }), settings, h.vault, path => plugin.ensureFolderExists(path, []), { request: broken.request, trash: file => h.app.fileManager.trashFile(file) });
	assert.equal(failed.items[0].status, 'failed'); assert.equal(failed.createdFiles.length, 0);
	assert(!h.files.has('Saved/X/attachments/post_43_video_1.mp4'));
	// A server that ignores the range sends the whole file, saved as is.
	const whole = await h.downloadMedia(post({ id: '44', media: [video] }), settings, h.vault, path => plugin.ensureFolderExists(path, []), { request: async () => ({ status: 200, headers: { 'Content-Type': 'video/mp4' }, arrayBuffer: new ArrayBuffer(4) }) });
	assert.equal(whole.items[0].status, 'downloaded');
});

test('a long video download reports progress and can be canceled', async () => {
	const h = harness(), plugin = new h.Plugin();
	const settings = h.normalizeSettings({ downloadImages: true, downloadVideos: true });
	const part = h.VIDEO_PART_BYTES, total = part * 3;
	h.vault.appendBinary = async () => {};
	const video = { kind: 'video', sourceUrl: 'https://video.twimg.com/a.mp4', index: 1 };
	const request = async (url, headers) => {
		const from = Number(headers.Range.match(/(\d+)-/)[1]), end = Math.min(from + part, total) - 1;
		return { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${from}-${end}/${total}` }, arrayBuffer: new ArrayBuffer(end - from + 1) };
	};
	const seen = [];
	let observed, cancelAt = false;
	const observe = (p, item, size) => {
		const controller = new AbortController();
		observed = { size };
		return { signal: controller.signal, update: n => { seen.push(n); if (n >= part * 2 && cancelAt) controller.abort(); }, end: () => seen.push('end') };
	};
	const done = await h.downloadMedia(post({ media: [video] }), settings, h.vault, path => plugin.ensureFolderExists(path, []), { request, observe });
	assert.equal(done.items[0].status, 'downloaded'); assert.equal(observed.size, total);
	assert.equal(seen.join(), `${part},${part * 2},${total},end`);
	seen.length = 0; cancelAt = true;
	const canceled = await h.downloadMedia(post({ id: '43', media: [video] }), settings, h.vault, path => plugin.ensureFolderExists(path, []), { request, observe, trash: file => h.app.fileManager.trashFile(file) });
	assert.equal(canceled.items[0].status, 'failed'); assert.equal(canceled.items[0].error, 'Download canceled');
	assert.equal(canceled.createdFiles.length, 0); assert.equal(seen.join(), `${part},${part * 2},end`);
	// A video downloaded in one part needs no progress.
	observed = undefined;
	await h.downloadMedia(post({ id: '44', media: [video] }), settings, h.vault, path => plugin.ensureFolderExists(path, []), { request: async () => ({ status: 200, headers: { 'Content-Type': 'video/mp4' }, arrayBuffer: new ArrayBuffer(4) }), observe });
	assert.equal(observed, undefined);
});

test('a link preview\'s image is the cover when the post has no image or video', async () => {
	const card = { url: 'https://example.com/article', title: 'An article', domain: 'example.com', image: { url: 'https://pbs.twimg.com/card_img/1/abc?format=jpg&name=800x419' } };
	const setup = (h, extra = {}) => h.setRequest(async ({ url }) => {
		if (url.includes('api.fxtwitter')) return { status: 200, json: { tweet: { id: '80', text: 'Read this', author: { name: 'Alice', screen_name: 'alice' }, card, ...extra } } };
		return response(url.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
	});
	let h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; setup(h);
	await plugin.clipPost('https://x.com/alice/status/80', false, '');
	const note = notes(h)[0].content;
	assert.equal(h.frontmatter(note).cover, '[[Saved/X/attachments/post_80_preview.jpg]]');
	assert(h.files.has('Saved/X/attachments/post_80_preview.jpg'));
	assert(!note.slice(note.indexOf('\n---\n')).includes('_preview'), 'the preview is not shown in the note body');
	// Images not downloaded: the image URL, or nothing with "omit".
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.settings.downloadImages = false; setup(h);
	await plugin.clipPost('https://x.com/alice/status/80', false, '');
	assert.equal(h.frontmatter(notes(h)[0].content).cover, card.image.url);
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.settings.downloadImages = false; plugin.settings.skippedMediaMode = 'omit'; setup(h);
	await plugin.clipPost('https://x.com/alice/status/80', false, '');
	assert.equal(h.frontmatter(notes(h)[0].content).cover, undefined);
	// Link previews as covers off: X's card image is not used either.
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; plugin.settings.linkCovers = false; setup(h);
	await plugin.clipPost('https://x.com/alice/status/80', false, '');
	assert.equal(h.frontmatter(notes(h)[0].content).cover, undefined);
	assert(![...h.files.keys()].some(p => p.includes('_preview')));
	// A video's thumbnail comes first; the preview is not downloaded then.
	h = harness(); plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	setup(h, { media: { all: [{ type: 'video', url: 'https://video.twimg.com/v.mp4', thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg' }] } });
	await plugin.clipPost('https://x.com/alice/status/80', false, '');
	assert.equal(h.frontmatter(notes(h)[0].content).cover, '[[Saved/X/attachments/post_80_video_1_thumb.jpg]]');
	assert(![...h.files.keys()].some(p => p.includes('_preview')));
	// The preview is parsed from FxTwitter's card; an image off X's servers is ignored.
	const ref = { screenName: 'alice', statusId: '80' };
	assert.deepEqual(plain(h.normalizePostResponse({ tweet: { id: '80', text: 'x', card } }, 'fx', ref).linkPreview), { url: card.url, title: 'An article', domain: 'example.com', imageUrl: card.image.url });
	assert.equal(h.normalizePostResponse({ tweet: { id: '80', text: 'x', card: { ...card, image: { url: 'https://evil.example/i.jpg' } } } }, 'fx', ref).linkPreview.imageUrl, undefined);
	assert.equal(h.normalizePostResponse({ tweet: { id: '80', text: 'x' } }, 'fx', ref).linkPreview, undefined);
	// A card for a plain http link keeps its image.
	assert.equal(h.normalizePostResponse({ tweet: { id: '80', text: 'x', card: { ...card, url: 'http://example.com/article' } } }, 'fx', ref).linkPreview.imageUrl, card.image.url);
});

test('without an image from X, the link preview is read from the linked page', async () => {
	const page = '<html><head><meta property="og:title" content="An article"><meta content="/img/cover.png?a=1&amp;b=2" property="og:image"></head></html>';
	const requested = [];
	const setup = (h, { text = 'Read this https://example.com/article.', html = page, type = 'text/html; charset=utf-8' } = {}) => h.setRequest(async ({ url }) => {
		requested.push(url);
		if (url.includes('api.fxtwitter')) return { status: 200, json: { tweet: { id: '81', text, author: { name: 'Alice', screen_name: 'alice' } } } };
		if (url.startsWith('https://example.com/article')) return { status: 200, headers: { 'Content-Type': type }, text: html };
		return response('image/png');
	});
	const clip = async (configure = () => {}, options) => {
		const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false; configure(plugin.settings); setup(h, options);
		requested.length = 0;
		await plugin.clipPost('https://x.com/alice/status/81', false, '');
		return { h, cover: h.frontmatter(notes(h)[0].content).cover };
	};
	let { h, cover } = await clip();
	assert.equal(cover, '[[Saved/X/attachments/post_81_preview.png]]');
	assert(requested.includes('https://example.com/img/cover.png?a=1&b=2'), requested.join());
	assert(h.files.has('Saved/X/attachments/post_81_preview.png'));
	// Images not downloaded: the image's URL.
	({ cover } = await clip((s) => { s.downloadImages = false; }));
	assert.equal(cover, 'https://example.com/img/cover.png?a=1&b=2');
	// Turned off, or nothing would show it: the page is not read.
	({ cover } = await clip((s) => { s.linkCovers = false; }));
	assert.equal(cover, undefined); assert(!requested.some((url) => url.includes('example.com')));
	({ cover } = await clip((s) => { s.downloadImages = false; s.skippedMediaMode = 'omit'; }));
	assert.equal(cover, undefined); assert(!requested.some((url) => url.includes('example.com')));
	// A page without a preview image, or that is not a page, gives no cover.
	({ cover } = await clip(undefined, { html: '<html><head><title>Plain</title></head></html>' }));
	assert.equal(cover, undefined);
	({ cover } = await clip(undefined, { type: 'application/pdf' }));
	assert.equal(cover, undefined);
	// X's own links have no preview to read.
	({ cover } = await clip(undefined, { text: 'See https://x.com/bob/status/1234567890123456789' }));
	assert.equal(cover, undefined); assert.equal(requested.filter((url) => !url.includes('api.')).length, 0);
});

test('link preview pages: tags, links and hosts', async () => {
	const h = harness();
	const base = 'https://example.com/a/page';
	assert.equal(h.pageImage(`<meta name='twitter:image' content='https://cdn.example.com/t.jpg'><meta property=og:image content=//cdn.example.com/o.jpg>`, base), 'https://cdn.example.com/o.jpg');
	assert.equal(h.pageImage('<meta property="og:image" content="http://example.com/x.jpg"><meta name="twitter:image" content="pic.jpg">', base), 'https://example.com/a/pic.jpg', 'an http image is skipped for the next tag');
	assert.equal(h.pageImage('<meta property="og:image" content="https://localhost/x.jpg">', base), undefined);
	assert.equal(h.pageImage('<p>no tags</p>', base), undefined);
	for (const bad of ['https://192.168.1.10/x', 'https://printer.local/x', 'https://intranet/x', 'https://user:pw@example.com/x', 'https://example.com:8443/x', 'ftp://example.com/x']) assert.equal(h.webUrl(bad), undefined, bad);
	const post = (text, linkPreview) => ({ ...h.normalizePostResponse({ tweet: { id: '1', text } }, 'fx', { screenName: 'alice', statusId: '1' }), ...(linkPreview ? { linkPreview } : {}) });
	assert.equal(h.sharedLink(post('Look (https://example.com/one), and https://example.org/two')), 'https://example.com/one');
	assert.equal(h.sharedLink(post('https://t.co/abc https://twitter.com/bob http://example.net/x!')), 'http://example.net/x');
	assert.equal(h.sharedLink(post('https://example.com/text', { url: 'https://example.org/card' })), 'https://example.org/card');
	assert.equal(h.sharedLink(post('No link')), undefined);
	// An http link is read over https first, then over http if that fails.
	const page = '<meta property="og:image" content="https://example.com/i.jpg">';
	const tried = [];
	const answer = (ok) => async (url) => { tried.push(url); if (!ok(url)) throw Error('refused'); return { status: 200, headers: { 'content-type': 'text/html' }, text: page }; };
	assert.equal((await h.fetchLinkPreview(post('http://example.com/a'), answer(() => true))).imageUrl, 'https://example.com/i.jpg');
	assert.deepEqual(tried, ['https://example.com/a']);
	tried.length = 0;
	assert.equal((await h.fetchLinkPreview(post('http://example.com/a'), answer((url) => url.startsWith('http:')))).url, 'http://example.com/a');
	assert.deepEqual(tried, ['https://example.com/a', 'http://example.com/a']);
	// A page that never answers gives no cover.
	const preview = await h.fetchLinkPreview(post('https://example.com/slow'), () => new Promise(() => {}), 10);
	assert.equal(preview, undefined);
});

test('failed downloads are listed in an errors property, whatever the template', async () => {
	const h = harness(), plugin = new h.Plugin(); api(h, post({ media: sourceMedia })); h.vault.failBinary = true;
	await plugin.clipPost(post().url, false, '');
	const note = notes(h)[0], fm = h.frontmatter(note.content);
	assert.deepEqual(plain(fm.errors), ['Image 1 not downloaded: disk full', 'Video 2 not downloaded: disk full']);
	// Updated once the downloads work: the property is gone.
	h.vault.failBinary = false; plugin.askToUpdateExisting = async () => true;
	await plugin.clipPost(post().url, false, '');
	assert.equal('errors' in h.frontmatter(notes(h)[0].content), false);
	// Rendering: any template, even without properties; quoted, thread and cover failures, missing
	// translations and earlier problems; errors in plain words.
	const failed = (index, error, extra = {}) => ({ kind: 'image', sourceUrl: `https://pbs.twimg.com/media/${index}.jpg`, index, status: 'failed', error, ...extra });
	const data = { post: post(), media: [failed(1, 'Request failed, status 403'), failed(2, 'x', { quoted: true }), { kind: 'image', sourceUrl: 'https://pbs.twimg.com/media/3.jpg', index: 3, status: 'downloaded', localPath: 'a.jpg' }],
		thread: [{ post: post({ id: '7' }), media: [failed(1, 'Request Failed. UnknownHostException Unable to resolve host "pbs.twimg.com"')] }],
		coverError: 'Not an image', issues: ['Thread not loaded, only this post saved: no connection'], manualTags: [], autoTags: [], savedAt: new Date('2026-01-01T12:00:00Z') };
	data.post = { ...data.post, translationIssue: 'no connection' }; data.thread[0].post.translationIssue = "X's translation service did not answer";
	data.media[1].error = 'Media server returned 404';
	for (const frontmatterTemplate of ['', 'post_url: "[post_url]"', 'errors: "mine"']) {
		const settings = h.normalizeSettings({ templateMode: 'custom', noteTemplate: 'Body', frontmatterTemplate });
		assert.deepEqual(plain(h.frontmatter(h.renderNote(data, settings)).errors), ['Thread not loaded, only this post saved: no connection', 'Translation unavailable: no connection', 'Image 1 not downloaded: Request failed, status 403', "Quoted post's image 2 not downloaded: no longer on X",
			"Post 2 translation unavailable: X's translation service did not answer", 'Post 2, image 1 not downloaded: no connection', 'Cover image not downloaded: X sent something that is not the file'], frontmatterTemplate);
	}
	assert.equal(h.renderNote({ ...data, post: post(), media: [], thread: [], coverError: undefined, issues: undefined }, h.normalizeSettings({ templateMode: 'custom', noteTemplate: 'Body', frontmatterTemplate: '' })), 'Body\n', 'no failures: no property');
});

test('a download cut by switching apps fails at once in the background, and is tried again once back', async () => {
	const h = harness();
	const cut = () => Error('java.net.SocketException: Software caused connection abort');
	// Cut and still in the background: says so at once, in plain words, so the note is saved without waiting.
	let calls = 0;
	await assert.rejects(h.resumable(async () => { calls++; h.setInBackground(true); throw cut(); }, 0), error => error.message === h.INTERRUPTED);
	assert.equal(calls, 1);
	assert.equal(h.plainReason(h.INTERRUPTED), 'interrupted while Obsidian was in the background');
	assert.equal(h.isTemporaryError(h.INTERRUPTED), true);
	// Cut in the background but back already: tried once more, and saved.
	h.setInBackground(false); calls = 0;
	const back = await h.resumable(async () => { calls++; if (calls === 1) { h.setInBackground(true); h.setInBackground(false); throw cut(); } return 'saved'; }, 0);
	assert.equal(back, 'saved'); assert.equal(calls, 2);
	await new Promise(resolve => setTimeout(resolve, 5));
	// In the foreground: a connection error is not retried, and stays a connection error.
	calls = 0;
	await assert.rejects(h.resumable(async () => { calls++; throw cut(); }, 0), /Software caused/); assert.equal(calls, 1);
	assert.equal(h.plainReason(cut()), 'no connection');
	assert.equal(h.isNetworkError(Error('Download canceled')), false, 'a canceled download is not a lost connection');
});

test('Retry failed downloads fetches only the missing files of the notes that have failed downloads', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	await plugin.retryFailedDownloads();
	assert.equal(h.notices.at(-1), 'No saved post has failed downloads.');
	const ids = { broken: '1001', fine: '1002' };
	const fetched = [];
	h.setRequest(async ({ url }) => {
		const id = url.match(/status\/(\d+)/)?.[1];
		if (/api\.(fx|vx)twitter/.test(url)) return { status: 200, json: { tweet: { id, url: `https://x.com/alice/status/${id}`, text: `Post ${id}`, author: { name: 'Alice', screen_name: 'alice' }, media: { all: [{ type: 'photo', url: `https://pbs.twimg.com/media/${id}_a.jpg` }, { type: 'photo', url: `https://pbs.twimg.com/media/${id}_b.jpg` }] } } } };
		fetched.push(url);
		if (url.includes(`${ids.broken}_b`) && h.cutSecond) throw Error('net::ERR_INTERNET_DISCONNECTED');
		return { status: 200, headers: { 'Content-Type': 'image/jpeg' }, arrayBuffer: new ArrayBuffer(4) };
	});
	h.cutSecond = true;
	await plugin.clipPost(`https://x.com/alice/status/${ids.broken}`, false, '');
	await plugin.clipPost(`https://x.com/alice/status/${ids.fine}`, false, '');
	assert(h.notices.some(n => /image 2: no connection\. The note stays pending: X Clipper will try again/.test(n)), h.notices.join('\n'));
	const broken = notes(h).find(f => f.content.includes(`Post ${ids.broken}`));
	assert.deepEqual(plain(h.frontmatter(broken.content).errors), ['Image 2 not downloaded: no connection']);
	assert.equal(h.frontmatter(broken.content).pending, true, 'left pending, to be finished later');
	h.cutSecond = false; fetched.length = 0;
	await plugin.retryFailedDownloads();
	assert.equal(h.notices.at(-1), 'Updated 1 of 1 saved post.');
	assert.equal(fetched.length, 1, 'only the missing file'); assert(fetched[0].includes(`/media/${ids.broken}_b`), fetched[0]);
	assert.equal('errors' in h.frontmatter(broken.content), false);
	assert(broken.content.includes(`post_${ids.broken}_image_1`) && broken.content.includes(`post_${ids.broken}_image_2`));
	await plugin.retryFailedDownloads();
	assert.equal(h.notices.at(-1), 'No saved post has failed downloads.');
});

test('a clip that went through the background does not open its note, a notice offers it instead', async () => {
	const h = harness(), plugin = new h.Plugin();
	api(h, post({ text: 'Background' }));
	h.setInBackground(true);
	try { await plugin.clipPost(post().url, true, ''); } finally { h.setInBackground(false); }
	assert(!h.operations.some(op => op[0] === 'open'));
	const notice = h.noticeObjects.find(n => n.messageEl.querySelectorAll('.x-clipper-update-retry').length);
	assert(notice);
	notice.messageEl.querySelectorAll('.x-clipper-update-retry')[0].events.click({ stopPropagation() {} });
	await new Promise(resolve => setTimeout(resolve, 0));
	assert(notice.hidden); assert(h.operations.some(op => op[0] === 'open'));
});

test('a clip creates its note at once, marked pending, and fills it in; the mark goes once done', async () => {
	const h = harness(), plugin = new h.Plugin();
	const payload = post({ text: 'Draft text', media: [sourceMedia[0]] });
	api(h, payload);
	const fetch = h.request;
	const seen = [];
	h.setRequest(async options => { seen.push(notes(h).map(file => [file.name, h.frontmatter(file.content), file.content])); return fetch(options); });
	await plugin.clipPost(payload.url, false, '#later', false);
	// Before fetching: a note with the link, the tags and the clip's choices that differ from the settings (threads are on by default).
	assert.deepEqual(plain(seen[0].map(([name, properties]) => [name, properties])), [['Pending post (123456789).md', { post_url: payload.url, tags: ['later'], pending: true, pending_options: ['single post'] }]]);
	// Before the media: the post's text, still pending.
	const draft = seen.find(list => list.length && list[0][2].includes('Draft text'));
	assert(draft); assert.equal(draft[0][1].pending, true);
	// Done: one note, renamed, not pending, with its tags.
	assert.equal(notes(h).length, 1);
	const file = notes(h)[0];
	assert.notEqual(file.name, 'Pending post (123456789).md');
	assert.equal(h.frontmatter(file.content).pending, undefined); assert.equal(h.frontmatter(file.content).pending_options, undefined);
	assert(h.frontmatter(file.content).tags.includes('later'));
	// A post that X says is gone: its new pending note is removed.
	h.setRequest(async () => ({ status: 404, json: {} }));
	await assert.rejects(plugin.clipPost('https://x.com/alice/status/555', false, '', false));
	assert.equal(notes(h).length, 1);
});

test('a pending note left by Obsidian closing is finished on the next start, quietly, keeping its tags', async () => {
	const h = harness(), plugin = new h.Plugin();
	plugin.settings.openAfterSave = true;
	await plugin.ensureFolderExists('Saved/X', []);
	const pending = await h.vault.create('Saved/X/Pending post (123456789).md', `---\npost_url: ${post().url}\ntags:\n  - later\npending: true\n---\n`);
	api(h, post({ text: 'Resumed' }));
	await plugin.resumePending();
	assert.equal(notes(h).length, 1); assert.equal(notes(h)[0], pending, 'the same note, filled in');
	assert(h.frontmatter(pending.content).tags.includes('later')); assert.equal(h.frontmatter(pending.content).pending, undefined);
	assert(!h.operations.some(op => op[0] === 'open'), 'nothing is opened');
	assert(h.notices.includes('Finished 1 of 1 pending post.'));
	// Nothing left: no notice.
	const count = h.notices.length;
	await plugin.resumePending();
	assert.equal(h.notices.length, count);
});

test('media cut in the background: the note is saved at once, pending, and finished once Obsidian is back', async () => {
	const h = harness(), plugin = new h.Plugin();
	const payload = post({ media: [sourceMedia[0]] });
	api(h, payload);
	const fetch = h.request;
	h.setRequest(async options => { if (options.url.includes('twimg')) { h.setInBackground(true); throw Error('java.net.SocketException: Software caused connection abort'); } return fetch(options); });
	await plugin.clipPost(payload.url, false, '', false);
	assert.equal(notes(h).length, 1);
	const file = notes(h)[0];
	assert(file.content.includes('interrupted while Obsidian was in the background'));
	assert.equal(h.frontmatter(file.content).pending, true);
	assert(!h.operations.some(op => op[0] === 'binary'));
	h.setInBackground(false);
	h.setRequest(fetch);
	await plugin.resumePending();
	assert(h.operations.some(op => op[0] === 'binary'), 'the image is downloaded');
	assert.equal(notes(h).length, 1); assert(!file.content.includes('interrupted'));
	assert.equal(h.frontmatter(file.content).pending, undefined);
});

test('a clip stopped by a passing problem keeps its pending note, with the reason', async () => {
	const h = harness(), plugin = new h.Plugin();
	h.setRequest(async () => ({ status: 503, json: {} }));
	await assert.rejects(plugin.clipPost(post().url, false, '#later', false));
	assert.equal(notes(h).length, 1);
	const file = notes(h)[0];
	assert.equal(h.frontmatter(file.content).pending, true);
	assert.match(h.frontmatter(file.content).errors[0], /^Saving on \d{4}-\d{2}-\d{2} failed: X's service had a problem/);
});

test('pending_options: only the choices that differ from the settings, in words, read back the same', () => {
	const h = harness();
	assert.deepEqual(plain(h.pendingOptions({ thread: true, translationFirst: true }, { thread: true, translationFirst: true })), []);
	assert.deepEqual(plain(h.pendingOptions({ thread: false, translationFirst: false }, { thread: true, translationFirst: true })), ['single post', 'original first']);
	assert.deepEqual(plain(h.pendingOptions({ thread: true }, { thread: false })), ['whole thread']);
	assert.deepEqual(plain(h.readPendingOptions({ pending_options: ['single post', 'Original first', 'unknown'] })), { thread: false, translationFirst: false });
	assert.deepEqual(plain(h.readPendingOptions({ Pending_Options: 'whole thread' })), { thread: true });
	assert.deepEqual(plain(h.readPendingOptions({})), {});
});

test('rollback honors trash preferences without permanently deleting files', async () => {
	const h = harness(), plugin = new h.Plugin(); api(h, post({ media: sourceMedia }));
	h.vault.failNote = true;
	await assert.rejects(plugin.clipPost(post().url, false, ''), /disk full/);
	const trashed = h.operations.filter(operation => operation[0] === 'trash').map(operation => operation[1]);
	assert(trashed.some(path => path.endsWith('.jpg')) && trashed.some(path => path.endsWith('.mp4')) && trashed.includes('Saved/X'), trashed.join(', '));
	assert(!h.operations.some(operation => operation[0] === 'delete')); assert.equal(h.files.size, 1);
});

test('failed trash cleanup retains files and reports a warning without a permanent-delete fallback', async () => {
	const h = harness(), plugin = new h.Plugin(); api(h, post({ media: sourceMedia }));
	h.vault.failNote = true; h.app.failTrash = true;
	await assert.rejects(plugin.clipPost(post().url, false, ''), /disk full/);
	assert(h.notices.some(message => message.includes('could not be cleaned up')));
	assert(!h.operations.some(operation => operation[0] === 'delete'));
	assert.equal([...h.files.values()].filter(file => file instanceof h.TFile).length, 2);
});

test('cleanup skips replacement objects, referenced files and non-empty folders', async () => {
	const h = harness(), plugin = new h.Plugin(), folders = [];
	await plugin.ensureFolderExists('a/b', folders);
	const original = await h.vault.createBinary('a/b/replaced.jpg', new ArrayBuffer(1));
	const replacement = new h.TFile(original.path, new ArrayBuffer(2)); h.files.set(original.path, replacement);
	const referenced = await h.vault.createBinary('a/b/referenced.jpg', new ArrayBuffer(1));
	h.app.metadataCache.resolvedLinks = { 'other.md': { [referenced.path]: 1 } };
	await plugin.cleanup([original, referenced], folders);
	assert.equal(h.files.get(original.path), replacement); assert.equal(h.files.get(referenced.path), referenced);
	assert(h.files.has('a/b')); assert(!h.operations.some(operation => operation[0] === 'trash'));
});

test('excluded media: keys from attachment names and X URLs, references removed from the note text', () => {
	const h = harness();
	assert.equal(h.mediaUrlKey('https://pbs.twimg.com/media/GxAbC1?format=jpg&name=orig'), 'GxAbC1');
	assert.equal(h.mediaUrlKey('https://video.twimg.com/amplify_video/123/vid/avc1/720x1280/x.mp4?tag=14'), '123');
	assert.equal(h.mediaUrlKey('https://pbs.twimg.com/amplify_video_thumb/123/img/y.jpg'), '123');
	assert.equal(h.excludedKey(' Saved/X/attachments/post_1_image_2.jpg '), 'post_1_image_2');
	assert.equal(h.excludedKey('https://pbs.twimg.com/media/GxAbC1.jpg'), 'GxAbC1');
	const excluded = h.excludedFrom(['post_1_image_2', 'https://video.twimg.com/ext_tw_video/77/pu/vid/a.mp4']);
	assert.equal(excluded('1', { kind: 'image', index: 2, sourceUrl: 'https://pbs.twimg.com/media/b.jpg' }), true);
	assert.equal(excluded('2', { kind: 'image', index: 2, sourceUrl: 'https://pbs.twimg.com/media/b.jpg' }), false, 'another post of the thread');
	assert.equal(excluded('1', { kind: 'video', index: 1, sourceUrl: 'https://video.twimg.com/ext_tw_video/77/pu/vid/b.mp4' }), true, 'same video, other quality');
	assert.equal(h.isMediaUrl('https://pbs.twimg.com/profile_images/1/a_400x400.jpg'), false);
	const text = 'Text\n\n![[Saved/X/attachments/post_1_image_1.jpg|300]]\n\n[Image 2 \\(download failed\\)](<https://pbs.twimg.com/media/b?name=orig>)\n\n> ![[Saved/X/attachments/post_1_image_3.jpg]]';
	const mark = linkText => `*${linkText ?? 'Image'} (excluded)*`;
	assert.equal(h.replaceMediaReferences(text, 'Saved/X/attachments/post_1_image_1.jpg', undefined, mark), 'Text\n\n*Image (excluded)*\n\n[Image 2 \\(download failed\\)](<https://pbs.twimg.com/media/b?name=orig>)\n\n> ![[Saved/X/attachments/post_1_image_3.jpg]]');
	assert.equal(h.replaceMediaReferences(text, undefined, 'https://pbs.twimg.com/media/b.jpg', mark), 'Text\n\n![[Saved/X/attachments/post_1_image_1.jpg|300]]\n\n*Image 2 (download failed) (excluded)*\n\n> ![[Saved/X/attachments/post_1_image_3.jpg]]');
	assert.equal(h.replaceMediaReferences(text, 'Saved/X/attachments/post_1_image_3.jpg', undefined, mark).split('\n').at(-1), '> *Image (excluded)*', 'inside a quote');
	assert.equal(h.excludedMark('Video 2', { labels: { ...h.DEFAULT_LABELS, mediaExcluded: '' } }), '*Video 2*');
});

test('removing a media from a post: gone from the note, its file trashed, and never downloaded again', async () => {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	const id = '1001';
	const fetched = [];
	h.setRequest(async ({ url }) => {
		if (/api\.(fx|vx)twitter/.test(url)) return { status: 200, json: { tweet: { id, url: `https://x.com/alice/status/${id}`, text: 'Two images', author: { name: 'Alice', screen_name: 'alice' }, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/first.jpg' }, { type: 'photo', url: 'https://pbs.twimg.com/media/second.jpg' }] } } } };
		fetched.push(url);
		if (url.includes('second') && h.failSecond) return { status: 404 };
		return response('image/jpeg');
	});
	h.failSecond = true;
	await plugin.clipPost(`https://x.com/alice/status/${id}`, false, '');
	const saved = notes(h)[0];
	const first = h.vault.getAbstractFileByPath(`Saved/X/attachments/post_${id}_image_1.jpg`);
	assert(first && saved.content.includes(`![[${first.path}]]`));
	assert(saved.content.includes('pbs.twimg.com/media/second'), 'the failed image is a link');
	// Only the plugin's folders get the menus.
	await plugin.ensureFolderExists('Elsewhere/attachments', []);
	const other = h.insert(new h.TFile('Elsewhere/attachments/post_1_image_1.jpg', new ArrayBuffer(1)));
	const mine = h.insert(new h.TFile('Elsewhere/My note.md', `My own note\n\n![[${first.path}]]`));
	const copy = h.insert(new h.TFile('Saved/X/Another post (2002).md', `---\npost_url: https://x.com/bob/status/2002\n---\nAlso shows it\n\n![[${first.path}]]\n\n[Image 1](<https://pbs.twimg.com/media/second?name=orig>)`));
	assert.equal(plugin.isPostAttachment(first), true); assert.equal(plugin.isPostAttachment(other), false);
	assert.equal(plugin.isPostNote(saved), true); assert.equal(plugin.isPostNote(mine), false);
	assert.deepEqual(plain(plugin.notesShowing(first).map(f => f.path).sort()), [saved.path, copy.path].sort(), 'not the note outside the posts folder');
	// The downloaded image, then the failed one (its link): from every post's note that shows it.
	await plugin.excludeMedia([saved], { attachment: first });
	assert.equal(h.notices.at(-1), "Image 1 removed from 2 notes. It won't be downloaded again for these posts.");
	await plugin.excludeMedia([saved], { url: 'https://pbs.twimg.com/media/second.jpg?name=orig' });
	// Each one leaves a mark that links to it on X (the downloaded one's found in the post).
	assert(!saved.content.includes(first.path), saved.content);
	assert(saved.content.includes('[*Image 1 (excluded from downloads)*](<https://pbs.twimg.com/media/first?format=jpg&name=orig>)'), saved.content);
	assert(saved.content.includes('[*Image 2 (excluded from downloads)*](<https://pbs.twimg.com/media/second?format=jpg&name=orig>)'), saved.content);
	assert(!h.vault.getAbstractFileByPath(first.path), 'its file is trashed');
	assert.deepEqual(plain(h.frontmatter(saved.content).excluded_media), [`post_${id}_image_1`, 'second']);
	assert.equal(h.notices.at(-1), "Media removed from 2 notes. It won't be downloaded again for these posts.");
	assert(!copy.content.includes(first.path) && copy.content.includes('[*Image 1 (excluded from downloads)*](<https://pbs.twimg.com/media/second?name=orig>)'), copy.content);
	assert.deepEqual(plain(h.frontmatter(copy.content).excluded_media), [`post_${id}_image_1`, 'second']);
	assert(mine.content.includes(first.path), 'notes outside the posts folder are left alone');
	h.files.delete(copy.path); copy.parent.children = copy.parent.children.filter(f => f !== copy);
	// Updated: neither is downloaded again, and the list stays.
	h.failSecond = false; fetched.length = 0;
	plugin.askToUpdateSavedPosts = async list => ({ notes: list, media: { images: true, videos: true, covers: true } });
	await plugin.updateSavedPosts();
	assert.equal(h.notices.at(-1), 'Updated 1 of 1 saved post.');
	assert.deepEqual(fetched, []);
	assert.deepEqual(plain(h.frontmatter(saved.content).excluded_media), [`post_${id}_image_1`, 'second']);
	assert(!/post_1001_image/.test(saved.content.replace(/^---[\s\S]*?---/, '')), saved.content);
	const marks = saved.content.match(/\[\*Image \d \(excluded from downloads\)\*\]\(<[^>]+>\)/g);
	assert.deepEqual(plain(marks), ['[*Image 1 (excluded from downloads)*](<https://pbs.twimg.com/media/first?format=jpg&name=orig>)', '[*Image 2 (excluded from downloads)*](<https://pbs.twimg.com/media/second?format=jpg&name=orig>)'], 'the update writes the same marks');
	// A mark is not offered for removal again.
	const offered = plugin.mediaIn(saved.content, saved);
	assert.deepEqual(plain(offered.map(item => item.label)), []);
	assert.equal('errors' in h.frontmatter(saved.content), false, 'the failed download is no longer an error');
	// Taken out of the list: downloaded again by the next update.
	await h.app.fileManager.processFrontMatter(saved, data => { data.excluded_media = ['second']; });
	await plugin.updateSavedPosts();
	assert.deepEqual(fetched.map(url => url.match(/media\/(\w+)/)[1]), ['first']);
	assert(saved.content.includes(`![[Saved/X/attachments/post_${id}_image_1.jpg]]`));
});

test('post links are accepted without "https://" or "www."', () => {
	const h = harness();
	for (const link of ['x.com/alice/status/1', 'www.x.com/alice/status/1', 'twitter.com/alice/status/1', 'mobile.twitter.com/alice/status/1', '//x.com/alice/status/1', 'http://x.com/alice/status/1']) {
		assert.equal(h.parsePostUrl(link)?.statusId, '1', link);
	}
	assert.equal(h.parsePostUrl('example.com/alice/status/1'), null);
	assert.deepEqual(plain(h.parsePostUrls('x.com/alice/status/1 www.twitter.com/bob/status/2')), ['https://x.com/alice/status/1', 'https://www.twitter.com/bob/status/2']);
	assert.equal(h.protocolPostUrl({ text: 'Worth reading x.com/alice/status/3.' }), 'https://x.com/alice/status/3');
});
