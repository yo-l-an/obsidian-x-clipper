const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, note, post } = require('./helpers.cjs');

const link = { key: '0', value: { type: 'LINK', mutability: 'MUTABLE', data: { url: 'https://example.com/source' } } };
const article = {
	title: 'A useful article',
	content: {
		blocks: [
			{ type: 'header-two', text: 'Why this matters', inlineStyleRanges: [], entityRanges: [] },
			{ type: 'unstyled', text: 'Read the source and remember this.', inlineStyleRanges: [{ offset: 20, length: 8, style: 'Bold' }], entityRanges: [{ offset: 9, length: 6, key: 0 }] },
			{ type: 'unordered-list-item', text: 'First point', inlineStyleRanges: [], entityRanges: [] },
			{ type: 'unordered-list-item', text: 'Second point', inlineStyleRanges: [], entityRanges: [] },
			{ type: 'blockquote', text: 'Quoted idea', inlineStyleRanges: [], entityRanges: [] },
		],
		entityMap: [link],
	},
	cover_media: { media_info: { __typename: 'ApiImage', original_img_url: 'https://pbs.twimg.com/cover.jpg', original_img_width: 1200, original_img_height: 480 } },
	media_entities: [
		{ media_info: { __typename: 'ApiImage', original_img_url: 'https://pbs.twimg.com/cover.jpg' } },
		{ media_info: { __typename: 'ApiVideo', variants: [
			{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/v.m3u8' },
			{ content_type: 'video/mp4', bitrate: 256000, url: 'https://video.twimg.com/low.mp4' },
			{ content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/high.mp4' },
		] } },
	],
};

test('X Articles convert to readable Markdown with links, styles, lists and quotes', () => {
	const h = harness();
	assert.equal(h.articleToMarkdown(article), '## Why this matters\n\nRead the [source](<https://example.com/source>) and **remember** this.\n\n- First point\n- Second point\n\n> Quoted idea');
	assert.equal(h.articleTitle(article), 'A useful article');
});

test('article text is escaped and overlapping ranges nest correctly', () => {
	const h = harness();
	const md = h.articleToMarkdown({ content: { blocks: [
		{ type: 'unstyled', text: 'linked', inlineStyleRanges: [{ offset: 0, length: 6, style: 'BOLD' }], entityRanges: [{ offset: 0, length: 6, key: 0 }] },
		{ type: 'unstyled', text: '![[secret]] {{title}} #tag', entityRanges: [] },
		{ type: 'unstyled', text: '😀 bold', inlineStyleRanges: [{ offset: 3, length: 4, style: 'Bold' }] },
		{ type: 'unstyled', text: 'bad link', entityRanges: [{ offset: 0, length: 3, key: 1 }] },
	], entityMap: { 0: link.value, 1: { type: 'LINK', data: { url: 'javascript:alert(1)' } } } } });
	assert.equal(md, '[**linked**](<https://example.com/source>)\n\n\\!\\[\\[secret\\]\\] \\{\\{title\\}\\} \\#tag\n\n😀 **bold**\n\nbad link');
});

test('atomic code, embedded posts, dividers and LaTeX are preserved', () => {
	const h = harness();
	const md = h.articleToMarkdown({ content: { blocks: [
		{ type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 0 }] },
		{ type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 1 }] },
		{ type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 2 }] },
		{ type: 'atomic', text: 'E = mc^2', entityRanges: [{ offset: 0, length: 8, key: 3 }] },
	], entityMap: [
		{ key: '0', value: { type: 'MARKDOWN', data: { markdown: "```js\nconsole.log('saved');\n```" } } },
		{ key: '1', value: { type: 'TWEET', data: { tweetId: '123456789' } } },
		{ key: '2', value: { type: 'DIVIDER', data: {} } },
		{ key: '3', value: { type: 'LATEX', data: {} } },
	] } });
	assert.equal(md, "```js\nconsole.log('saved');\n```\n\nhttps://x.com/i/status/123456789\n\n---\n\n$$\nE = mc^2\n$$");
});

test('FxTwitter article responses become notes with full text, article title and media', () => {
	const h = harness(), ref = { screenName: 'alice', statusId: '42' };
	const post = h.normalizePostResponse({ tweet: { id: '42', text: 'https://t.co/preview', author: { name: 'Alice', screen_name: 'alice' }, article } }, 'fx', ref);
	assert.equal(post.articleTitle, 'A useful article'); assert.equal(post.textIsMarkdown, true);
	assert.deepEqual(plain(post.media.map(m => [m.kind, m.sourceUrl, m.index])), [['image', 'https://pbs.twimg.com/cover.jpg', 1], ['video', 'https://video.twimg.com/high.mp4', 2]]);
	assert.equal(post.media[0].width, 1200);
	const output = h.renderNote(note(post, { manualTags: [], autoTags: [] }), h.normalizeSettings());
	assert(output.includes('# A useful article\n')); assert(output.includes('## Why this matters')); assert(output.includes('**remember**'));
	const plainPost = h.normalizePostResponse({ tweet: { id: '42', text: 'An ordinary *post*', author: { name: 'Alice' } } }, 'fx', ref);
	assert.equal(plainPost.textIsMarkdown, undefined); assert(h.renderNote(note(plainPost), h.normalizeSettings()).includes('An ordinary \\*post\\*'));
});

const ref42 = { screenName: 'alice', statusId: '42' };
const img = (id, name) => ({ media_id: id, media_info: { __typename: 'ApiImage', original_img_url: `https://pbs.twimg.com/media/${name}.jpg`, original_img_width: 800, original_img_height: 400 } });
const longHeadline = 'How we rebuilt our entire data pipeline in six weeks without downtime';
const inlineArticle = {
	title: longHeadline, preview_text: 'A short preview',
	cover_media: img('c1', 'cover'),
	media_entities: [img('c1', 'cover'), img('m1', 'diagram')],
	content: {
		blocks: [
			{ type: 'unstyled', text: 'Before the diagram.', entityRanges: [] },
			{ type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 0 }] },
			{ type: 'unstyled', text: 'After the diagram.', entityRanges: [] },
		],
		entityMap: [{ key: '0', value: { type: 'MEDIA', mutability: 'Immutable', data: { entityKey: '0', mediaItems: [{ localMediaId: '1', mediaCategory: 'DraftTweetImage', mediaId: 'm1' }] } } }],
	},
};

test('article links with a post ID are accepted; internal article IDs get a helpful message', () => {
	const h = harness();
	assert.deepEqual(plain(h.parsePostUrl('https://x.com/alice/article/1234567890')), { screenName: 'alice', statusId: '1234567890' });
	assert.equal(h.parsePostUrl('https://x.com/i/web/article/123').statusId, '123');
	assert.equal(h.parsePostUrl('https://x.com/i/article/987'), null);
	assert.match(h.postUrlError('https://x.com/i/article/987'), /cannot be looked up/);
	assert.equal(h.postUrlError('https://example.com'), 'Enter a valid X/Twitter post URL.');
});

test('article images are placed where they appear in the text; the cover goes on top', () => {
	const h = harness();
	const p = h.normalizePostResponse({ tweet: { id: '42', text: 'https://t.co/abc', author: { name: 'Alice', screen_name: 'alice' }, article: inlineArticle } }, 'fx', ref42);
	assert.deepEqual(plain(p.media.map(m => [m.sourceUrl.split('/').pop(), !!m.inline, !!m.cover])), [['cover.jpg', false, true], ['diagram.jpg', true, false]]);
	const media = p.media.map(m => ({ ...m, status: 'downloaded', localPath: `X Posts/attachments/${m.sourceUrl.split('/').pop()}` }));
	const output = h.renderNote({ post: p, media, manualTags: [], autoTags: [], savedAt: new Date('2026-01-01T12:00:00Z') }, h.normalizeSettings());
	const body = output.slice(output.indexOf('\n---\n') + 5);
	assert(body.trimStart().startsWith('![[X Posts/attachments/cover.jpg]]'), body);
	assert(body.indexOf('cover.jpg') < body.indexOf('> [!x-clipper-author]'));
	assert(body.includes('Before the diagram.\n\n![[X Posts/attachments/diagram.jpg]]\n\nAfter the diagram.'), body);
	assert.equal(body.split('cover.jpg').length, 2, 'the cover is shown once');
	const custom = h.renderNote({ post: p, media, manualTags: [], autoTags: [], savedAt: new Date() }, h.normalizeSettings({ templateMode: 'custom', frontmatterTemplate: '', noteTemplate: '[post_text]\n\n[media]' }));
	assert(custom.trimEnd().endsWith('![[X Posts/attachments/cover.jpg]]'), 'without [article_cover] the cover stays in [media]');
	assert(!output.includes(''));
	const fm = h.frontmatter(output); assert.equal(fm.type, 'article'); assert.equal(fm.image_count, 2);
	const yaml = h.renderNote({ post: p, media, manualTags: [], autoTags: [], savedAt: new Date() }, h.normalizeSettings({ templateMode: 'custom', noteTemplate: 'x', frontmatterTemplate: 'text: "[post_text]"' }));
	assert(!h.frontmatter(yaml).text.includes('')); assert(h.frontmatter(yaml).text.includes('Before the diagram.'));
	assert.equal(h.frontmatter(h.renderNote({ post: post(), media: [], manualTags: [], autoTags: [], savedAt: new Date() }, h.normalizeSettings())).type, 'post');
});

test('article notes use the full headline as their title by default', () => {
	const h = harness(), when = new Date();
	const article = post({ articleTitle: longHeadline, text: 'Body', textIsMarkdown: true });
	assert.equal(h.renderFileName(article, when, h.normalizeSettings()), longHeadline + '.md');
	assert.equal(h.renderFileName(article, when, h.normalizeSettings({ labels: { articleFileName: 'Article - [article_title:20]' } })), 'Article - How we rebuilt our e….md');
	assert.equal(h.renderFileName(post({ text: longHeadline }), when, h.normalizeSettings()), 'How we rebuilt our entire data pipeline in six weeks without downtime.md');
});

test('a quoted X Article shows its headline, preview and cover', () => {
	const h = harness();
	const p = h.normalizePostResponse({ tweet: { id: '42', text: 'Worth a read', author: { name: 'Alice', screen_name: 'alice' },
		quote: { id: '40', url: 'https://x.com/carol/status/40', text: 'https://t.co/xyz', author: { name: 'Carol', screen_name: 'carol' }, article: inlineArticle } } }, 'fx', ref42);
	assert.equal(p.quoteArticleTitle, longHeadline); assert.equal(p.quoteText, 'A short preview');
	assert.deepEqual(plain(p.media.map(m => [m.sourceUrl.split('/').pop(), !!m.quoted])), [['cover.jpg', true]]);
	const media = p.media.map(m => ({ ...m, status: 'skipped' }));
	const output = h.renderNote({ post: p, media, manualTags: [], autoTags: [], savedAt: new Date() }, h.normalizeSettings({ downloadImages: false }));
	assert(output.includes(`> [!x-clipper-quote] [View post](<https://x.com/carol/status/40>)\n> > [!x-clipper-author]\n> > **[Carol](<https://x.com/carol>)**  \n> > [@carol](<https://x.com/carol>)\n>\n> **${longHeadline}**\n> A short preview\n>\n> [Image 1](<https://pbs.twimg.com/media/cover.jpg>)`), output);
	assert.equal(h.frontmatter(output).type, 'post');
});
