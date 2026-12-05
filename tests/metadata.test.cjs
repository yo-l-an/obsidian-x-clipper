const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post, note } = require('./helpers.cjs');

const ref = { screenName: 'alice', statusId: '42' };
const fxTweet = {
	id: '42', text: 'Replying with a quote', created_at: 'Wed Dec 31 09:30:00 +0000 2025', created_timestamp: 1767173400,
	likes: 1234, retweets: 5, replies: 6, quotes: 1, bookmarks: 2, views: 98765, lang: 'en',
	replying_to: 'bob', replying_to_status: '41',
	quote: { id: '40', url: 'https://x.com/carol/status/40', text: 'Original *idea*\nsecond line', author: { name: 'Carol', screen_name: 'carol', avatar_url: 'https://pbs.twimg.com/profile_images/c_normal.jpg' } },
	community_note: { text: 'Needs context.' },
	author: { name: 'Alice', screen_name: 'alice', avatar_url: 'https://pbs.twimg.com/profile_images/a.jpg', description: 'Bio', followers: 10 },
};

test('FxTwitter metadata is extracted, validated and optional', () => {
	const h = harness();
	const p = h.normalizePostResponse({ tweet: fxTweet }, 'fx', ref);
	assert.equal(p.postedAt.toISOString(), '2025-12-31T09:30:00.000Z');
	assert.deepEqual(plain({ ...p, postedAt: undefined, media: undefined }), {
		id: '42', url: 'https://x.com/alice/status/42', authorName: 'Alice', authorScreenName: 'alice', authorUrl: 'https://x.com/alice', text: 'Replying with a quote',
		likes: 1234, reposts: 5, replies: 6, quotes: 1, bookmarks: 2, views: 98765, lang: 'en', replyTo: 'bob', replyToUrl: 'https://x.com/bob/status/41',
		quoteUrl: 'https://x.com/carol/status/40', quoteAuthorName: 'Carol', quoteAuthorScreenName: 'carol', quoteAuthorAvatarUrl: 'https://pbs.twimg.com/profile_images/c_400x400.jpg', quoteText: 'Original *idea*\nsecond line',
		communityNote: 'Needs context.', authorAvatarUrl: 'https://pbs.twimg.com/profile_images/a.jpg', authorDescription: 'Bio', authorFollowers: 10,
	});
	const bare = h.normalizePostResponse({ tweet: { id: '42', text: 'x', likes: -1, views: null, replying_to: 'bad name', author: { avatar_url: 'javascript:x' } } }, 'fx', ref);
	for (const key of ['postedAt', 'likes', 'views', 'replyTo', 'authorAvatarUrl']) assert(!(key in bare), key);
});

test('vxTwitter metadata maps onto the same fields', () => {
	const h = harness();
	const p = h.normalizePostResponse({ tweetID: '42', text: 'x', user_name: 'Alice', user_screen_name: 'alice', date_epoch: 1767173400, likes: 3, retweets: 2, replies: 1, lang: 'fr', qrtURL: 'https://twitter.com/carol/status/40', replyingTo: 'bob', replyingToID: '41', communityNote: 'Note' }, 'vx', ref);
	assert.equal(p.postedAt.toISOString(), '2025-12-31T09:30:00.000Z');
	assert.deepEqual([p.likes, p.reposts, p.replies, p.lang, p.quoteUrl, p.replyToUrl, p.communityNote], [3, 2, 1, 'fr', 'https://x.com/carol/status/40', 'https://x.com/bob/status/41', 'Note']);
});

test('default template shows reply, quote, note and posted time; YAML gets typed metadata', () => {
	const h = harness(), settings = h.normalizeSettings();
	const p = h.normalizePostResponse({ tweet: fxTweet }, 'fx', ref);
	const output = h.renderNote(note(p), settings), fm = h.frontmatter(output);
	assert.equal(fm.date_posted, h.propertyDate(new Date('2025-12-31T09:30:00Z'))); assert.match(fm.date_posted, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
	assert.deepEqual(Object.keys(fm), ['tags', 'type', 'author_handle', 'author_url', 'post_url', 'date_posted', 'date_saved', 'quoted_post_url', 'reply_to']);
	assert.deepEqual([fm.author_handle, fm.reply_to, fm.quoted_post_url, fm.image_count, fm.video_count], ['alice', 'https://x.com/bob/status/41', 'https://x.com/carol/status/40', undefined, undefined]);
	const order = ['> [!x-clipper-author]\n> ![alice|48](<https://pbs.twimg.com/profile_images/a.jpg>) **[Alice](<https://x.com/alice>)**  \n> [@alice](<https://x.com/alice>)', '**Replying to:** [@bob](<https://x.com/bob/status/41>)', 'Replying with a quote', '> [!x-clipper-quote] [View post](<https://x.com/carol/status/40>)\n> > [!x-clipper-author]\n> > ![carol|40](<https://pbs.twimg.com/profile_images/c_400x400.jpg>) **[Carol](<https://x.com/carol>)**  \n> > [@carol](<https://x.com/carol>)\n>\n> Original \\*idea\\*\n> second line', '> [!note] Community note\n> Needs context.'];
	let index = -1; for (const part of order) { const next = output.indexOf(part); assert(next > index, part); index = next; }
	for (const absent of ['# ', '**Author:**', '**Posted:**', '**Saved:**', 'Original Tweet']) assert(!output.slice(output.indexOf('\n---\n')).includes(absent), absent);
	const custom = h.normalizeSettings({ templateMode: 'custom', noteTemplate: '[stats_line]|[lang]|[if views]v[/if]', frontmatterTemplate: 'likes: "[likes]"\nviews: "[views]"\nfollowers: "[author_followers]"' });
	const out = h.renderNote(note(p), custom);
	assert(out.includes('1,234 likes · 5 reposts · 6 replies · 98,765 views|en|v'));
	assert.deepEqual(plain(h.frontmatter(out)), { likes: 1234, views: 98765, followers: 10 });
	const bodyOnly = { ...custom, frontmatterTemplate: '' };
	assert.equal(h.renderNote(note(post()), bodyOnly), '||\n');
	assert.equal(h.renderNote(note(post({ likes: 3 })), { ...bodyOnly, labels: { ...custom.labels, stats: '♥ [likes] · [views] views' } }), '♥ 3||\n');
	const plainPost = h.renderNote(note(post()), settings);
	for (const absent of ['Replying to', 'x-clipper-quote', '[!note]', 'date_posted', 'likes', 'lang']) assert(!plainPost.includes(absent), absent);
});

test('title and file name formats can use the posted date; saved templates are kept as they are', () => {
	const h = harness(), p = post({ postedAt: new Date('2025-12-31T09:30:00Z') });
	const settings = h.normalizeSettings({ dateFormat: 'YYYY', templateMode: 'custom', noteTemplate: '# [title]', labels: { title: '[author_name] on [posted_display]', fileName: '[posted_display] [author_screen_name]' } });
	assert(h.renderNote(note(p), settings).includes('# Alice on 2025')); assert.equal(h.renderFileName(p, new Date(), settings), '2025 alice.md');
	const legacy = h.normalizeSettings({ noteTemplate: '# {{title}}', frontmatterTemplate: 'author: "{{author_name}}"\nauthor_url: "{{author_url}}"\npost_url: "{{post_url}}"\ndate_saved: "{{date_saved}}"\ntags: "{{tags}}"' });
	assert.equal(legacy.noteTemplate, '# {{title}}'); assert(legacy.frontmatterTemplate.startsWith('author: "{{author_name}}"'));
});

test('date properties are assigned the Date & time type when Obsidian supports it', async () => {
	const h = harness(), plugin = new h.Plugin(); await plugin.loadSettings();
	const types = { date_saved: 'text', date_posted: 'datetime' }, calls = [];
	h.app.metadataTypeManager = { getAssignedType: name => types[name], setType: (name, type) => { calls.push([name, type]); types[name] = type; } };
	h.setRequest(async ({ url }) => ({ status: 200, json: { tweet: { id: url.split('/').pop(), text: 'Hello', author: { name: 'Alice', screen_name: 'alice' } } } }));
	await plugin.clipPost('https://x.com/alice/status/7', false, '');
	assert.deepEqual(plain(calls), [['date_saved', 'datetime']]);
	assert.deepEqual(plain(h.dateProperties(h.compileTemplates(h.normalizeSettings({ templateMode: 'custom', noteTemplate: 'x', frontmatterTemplate: 'saved: "[date_saved]"\nlabel: "on [date_saved]"\nposted: "{{date_posted}}"' })))), ['saved', 'posted']);
	delete h.app.metadataTypeManager; await plugin.clipPost('https://x.com/alice/status/8', false, '');
	assert.deepEqual([...h.files.keys()].filter(path => path.endsWith('.md')).sort(), ['X Posts/Hello 1.md', 'X Posts/Hello.md']);
});

test('profile links use the permanent user ID when the API provides it, else the handle', () => {
	const h = harness(), ref = { screenName: 'alice', statusId: '42' };
	const p = h.normalizePostResponse({ tweet: { id: '42', text: 'Hi', author: { id: '1001', name: 'Alice', screen_name: 'alice' },
		quote: { id: '40', url: 'https://x.com/carol/status/40', text: 'Q', author: { id: 2002, name: 'Carol', screen_name: 'carol' } } } }, 'fx', ref);
	assert.equal(p.authorUrl, 'https://x.com/i/user/1001'); assert.equal(p.authorId, '1001'); assert.equal(p.quoteAuthorId, '2002');
	const settings = h.normalizeSettings({ saveQuotedPosts: false });
	const output = h.renderNote(note(p, { manualTags: [], autoTags: [] }), settings);
	assert.equal(h.frontmatter(output).author_url, 'https://x.com/i/user/1001');
	assert(output.includes('**[Alice](<https://x.com/i/user/1001>)**') && output.includes('[@alice](<https://x.com/i/user/1001>)'), output);
	assert(output.includes('**[Carol](<https://x.com/i/user/2002>)**'), output);
	assert.equal(h.normalizePostResponse({ tweet: { id: '42', text: 'Hi', author: { id: 'not-a-number', screen_name: 'alice' } } }, 'fx', ref).authorUrl, 'https://x.com/alice');
	assert.equal(h.normalizePostResponse({ text: 'Hi', tweetID: '42', user_screen_name: 'alice', user_name: 'Alice' }, 'vx', ref).authorUrl, 'https://x.com/alice');
});
