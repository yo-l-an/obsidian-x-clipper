const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post, note } = require('./helpers.cjs');
const ref = { screenName: 'alice', statusId: '42' };

test('post text keeps URLs and @mentions clickable while escaping everything else', () => {
	const h = harness();
	assert.equal(h.formatPostText('Hi @bob_1, see https://example.com/a_b?x=1. ![[x]] mail a@b.com'),
		'Hi [@bob\\_1](<https://x.com/bob_1>), see <https://example.com/a_b?x=1>. \\!\\[\\[x\\]\\] mail a@b.com');
	assert.equal(h.formatPostText('(https://t.co/abc)'), '(<https://t.co/abc>)');
	const output = h.renderNote(note(post({ text: 'Read https://example.com/a_b' })), h.normalizeSettings());
	assert(output.includes('Read <https://example.com/a_b>'));
	assert(h.preparePreviewMarkdown('<https://example.com/a> <b>x</b>').includes('<https://example.com/a> &lt;b>'));
});

test('images are requested at original size', () => {
	const h = harness();
	assert.equal(h.originalImageUrl('https://pbs.twimg.com/media/Abc.jpg'), 'https://pbs.twimg.com/media/Abc?format=jpg&name=orig');
	assert.equal(h.originalImageUrl('https://pbs.twimg.com/media/Abc?format=png&name=small'), 'https://pbs.twimg.com/media/Abc?format=png&name=orig');
	for (const url of ['https://video.twimg.com/a.mp4', 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg']) assert.equal(h.originalImageUrl(url), url);
});

test('quoted post media and polls are kept, outside the main media list', () => {
	const h = harness();
	const p = h.normalizePostResponse({ tweet: {
		id: '42', text: 'Vote!', author: { name: 'Alice', screen_name: 'alice' },
		media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/media/Main.jpg' }] },
		poll: { choices: [{ label: 'Yes', count: 30, percentage: 75 }, { label: 'No [x]', count: 10, percentage: 25 }], total_votes: 40, ends_at: '2026-01-01T00:00:00Z' },
		quote: { id: '40', url: 'https://x.com/carol/status/40', text: 'Look', author: { name: 'Carol', screen_name: 'carol' }, media: { all: [{ type: 'video', url: 'https://video.twimg.com/q.mp4' }, { type: 'bogus' }] } },
	} }, 'fx', ref);
	assert.deepEqual(plain(p.media.map(m => [m.kind, m.index, !!m.quoted])), [['image', 1, false]]);
	const p2 = h.normalizePostResponse({ tweet: { id: '42', text: 'x', quote: { url: 'https://x.com/carol/status/40', author: { screen_name: 'carol' }, media: { all: [{ type: 'video', url: 'https://video.twimg.com/q.mp4' }] } } } }, 'fx', ref);
	assert.deepEqual(plain(p2.media.map(m => [m.kind, m.index, !!m.quoted])), [['video', 1, true]]);
	assert.equal(p.poll.totalVotes, 40); assert.equal(p.poll.endsAt.toISOString(), '2026-01-01T00:00:00.000Z');
	const quotedMedia = [{ ...p2.media[0], status: 'downloaded', localPath: 'X Posts/attachments/q.mp4' }];
	const settings = h.normalizeSettings({ templateMode: 'custom', frontmatterTemplate: '', noteTemplate: '[media]|[video_count]\n[quote_block]\n[poll_block]' });
	const output = h.renderNote(note({ ...p2, poll: p.poll }, { media: quotedMedia }), settings);
	assert(output.startsWith('|0\n> [!x-quote] [View post](<https://x.com/carol/status/40>)\n> > [!x-author]\n> > **[@carol](<https://x.com/carol>)**\n>\n> ![[X Posts/attachments/q.mp4]]\n'), output);
	assert(output.includes('**Poll** · 40 votes\n- Yes — 75%\n- No \\[x\\] — 25%'));
});

test('author header shows the remote profile picture, name and handle', () => {
	const h = harness();
	assert.equal(h.avatarUrl('https://pbs.twimg.com/profile_images/1/abc_normal.jpg'), 'https://pbs.twimg.com/profile_images/1/abc_400x400.jpg');
	const p = h.normalizePostResponse({ tweet: { id: '42', text: 'x', author: { name: 'Alice', screen_name: 'alice', avatar_url: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg' } } }, 'fx', ref);
	assert.equal(p.authorAvatarUrl, 'https://pbs.twimg.com/profile_images/1/abc_400x400.jpg');
	const settings = h.normalizeSettings({ templateMode: 'custom', frontmatterTemplate: '', noteTemplate: '[author_header]' });
	assert.equal(h.renderNote(note(p), settings), '> [!x-author]\n> ![alice|48](<https://pbs.twimg.com/profile_images/1/abc_400x400.jpg>) **[Alice](<https://x.com/alice>)**  \n> [@alice](<https://x.com/alice>)\n');
	assert.equal(h.renderNote(note(post({ authorAvatarUrl: 'https://evil.example/a.jpg' })), settings), '> [!x-author]\n> **[Alice](<https://x.com/alice>)**  \n> [@alice](<https://x.com/alice>)\n');
	const preview = h.preparePreviewMarkdown(h.renderNote(note(p), settings));
	assert(preview.startsWith('> [!x-author]\n> <span class="x-clipper-avatar-placeholder"')); assert(!preview.includes('x-clipper-media-placeholder'));
});

test('videos use the highest-bitrate MP4 variant', () => {
	const h = harness();
	const p = h.normalizePostResponse({ tweet: { id: '42', text: 'x', media: { all: [{ type: 'video', url: 'https://video.twimg.com/default.mp4', variants: [
		{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/v.m3u8' },
		{ content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/mid.mp4' },
		{ content_type: 'video/mp4', bitrate: 10368000, url: 'https://video.twimg.com/best.mp4' },
		{ content_type: 'video/mp4', bitrate: 256000, url: 'https://video.twimg.com/low.mp4' },
	] }] } } }, 'fx', ref);
	assert.equal(p.media[0].sourceUrl, 'https://video.twimg.com/best.mp4');
	assert.equal(h.bestVideoUrl('https://video.twimg.com/a.mp4', undefined), 'https://video.twimg.com/a.mp4');
});

test('video download is capped at 1080p, falling back to the smallest encoding', () => {
	const h = harness();
	const v = (size, bitrate) => ({ content_type: 'video/mp4', bitrate, url: `https://video.twimg.com/vid/avc1/${size}/x.mp4` });
	const all = [v('480x270', 256000), v('1920x1080', 10368000), v('3840x2160', 25128000), v('1280x720', 2176000)];
	assert.equal(h.bestVideoUrl('f', all), 'https://video.twimg.com/vid/avc1/1920x1080/x.mp4');
	assert.equal(h.bestVideoUrl('f', [v('1080x1920', 9000000), v('2160x3840', 20000000)]), 'https://video.twimg.com/vid/avc1/1080x1920/x.mp4');
	assert.equal(h.bestVideoUrl('f', [v('3840x2160', 25000000), v('2560x1440', 15000000)]), 'https://video.twimg.com/vid/avc1/2560x1440/x.mp4');
});

test('quote card falls back to a link when the quoted author is unknown, and uses the link label', () => {
	const h = harness();
	const settings = h.normalizeSettings({ templateMode: 'custom', frontmatterTemplate: '', noteTemplate: '[quote_block]', labels: { quoteLink: 'Open quote' } });
	const bare = h.renderNote(note({ ...h.normalizePostResponse({ tweet: { id: '42', text: 'x' } }, 'fx', ref), quoteUrl: 'https://x.com/i/status/40' }), settings);
	assert.equal(bare.trim(), '> [!x-quote] [Open quote](<https://x.com/i/status/40>)');
	assert.equal(h.normalizeSettings({ labels: { quoting: 'Old' } }).labels.quoteLink, 'View post');
});
