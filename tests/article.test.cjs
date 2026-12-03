const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, note } = require('./helpers.cjs');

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
