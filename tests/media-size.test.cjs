const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, plain, post, note } = require('./helpers.cjs');

function media(kind, width, height, index = 1) {
	return { kind, width, height, index, sourceUrl: `https://${kind === 'image' ? 'pbs' : 'video'}.twimg.com/test.${kind === 'image' ? 'jpg' : 'mp4'}` };
}
function render(h, body, items, mode = 'downloaded', overrides = {}) {
	const settings = h.normalizeSettings({ templateMode: 'custom', noteTemplate: body, frontmatterTemplate: '', skippedMediaMode: 'remote', ...overrides });
	const results = items.map(item => ({ ...item, status: mode, ...(mode === 'downloaded' ? { localPath: `X Posts/attachments/post_123_${item.kind}_${item.index}.${item.kind === 'image' ? 'jpg' : 'mp4'}` } : {}) }));
	return h.renderNote(note(post({ media: items }), { media: results }), settings);
}

test('Fx and vx dimensions normalize to the same optional metadata', () => {
	const h = harness(), ref = { screenName: 'a', statusId: '123' };
	const fx = h.normalizePostResponse({ tweet: { text: '', media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/test.jpg', width: 1920, height: 1080 }] } } }, 'fx', ref);
	const vx = h.normalizePostResponse({ text: '', media_extended: [{ type: 'image', url: 'https://pbs.twimg.com/test.jpg', size: { width: 1920, height: 1080 } }] }, 'vx', ref);
	assert.deepEqual(plain(fx.media), plain(vx.media)); assert.equal(fx.media[0].width, 1920); assert.equal(fx.media[0].height, 1080);
	for (const [width, height] of [[0, 720], [1280, -1], ['1280', 720], [Infinity, 720], [1.5, 720], [1280, undefined]]) {
		const result = h.normalizePostResponse({ tweet: { text: '', media: { videos: [{ url: 'https://video.twimg.com/a.mp4', width, height }] } } }, 'fx', ref);
		assert.equal(result.media[0].width, undefined); assert.equal(result.media[0].height, undefined);
	}
});

test('image and video orientation rules preserve aspect ratio and bounding boxes', () => {
	const h = harness();
	for (const kind of ['image', 'video']) {
		const options = h.parseMediaSizeOptions(kind === 'image' ? 'images' : 'videos', 'landscape=640 portrait=x640 square=480');
		assert.equal(h.mediaDisplayWidth(media(kind, 1920, 1080), options), 640);
		assert.equal(h.mediaDisplayWidth(media(kind, 1080, 1920), options), 360);
		assert.equal(h.mediaDisplayWidth(media(kind, 1000, 1000), options), 480);
		const box = h.parseMediaSizeOptions('media', 'size=400x400');
		assert.equal(h.mediaDisplayWidth(media(kind, 1600, 900), box), 400);
		assert.equal(h.mediaDisplayWidth(media(kind, 900, 1600), box), 225);
	}
});

test('square media uses landscape then generic fallback, unknown dimensions use only generic width', () => {
	const h = harness();
	assert.equal(h.mediaDisplayWidth(media('image', 1000, 1000), h.parseMediaSizeOptions('images', 'landscape=600 size=500')), 600);
	assert.equal(h.mediaDisplayWidth(media('image', 1000, 1000), h.parseMediaSizeOptions('images', 'size=500')), 500);
	const unknown = media('image', undefined, undefined);
	assert.equal(h.mediaDisplayWidth(unknown, h.parseMediaSizeOptions('images', 'landscape=640 portrait=360')), undefined);
	assert.equal(h.mediaDisplayWidth(unknown, h.parseMediaSizeOptions('images', 'size=480 portrait=x640')), 480);
	assert.equal(h.mediaDisplayWidth(unknown, h.parseMediaSizeOptions('images', 'size=x640')), undefined);
});

test('per-kind media overrides preserve mixed ordering and remain local to each placeholder', () => {
	const h = harness(), items = [media('video', 720, 1280, 1), media('image', 1280, 720, 2)];
	const output = render(h, '[media landscape=500 portrait=x500 image_landscape=640 video_portrait=x640]\n[images size=200]', items);
	assert(output.startsWith('![[X Posts/attachments/post_123_video_1.mp4|360]]'));
	assert(output.includes('post_123_image_2.jpg|640]]'));
	assert(output.includes('post_123_image_2.jpg|200]]'));
	assert(!output.includes('image_2.jpg|500]]'));
});

test('size options work with conditions, legacy tokens, and escaped literal tokens', () => {
	const h = harness(), items = [media('image', 720, 1280)];
	assert(render(h, '[if images][images portrait=x640][/if]', items).includes('image_1.jpg|360]]'));
	assert(render(h, '{{images portrait=x640}}', items).includes('image_1.jpg|360]]'));
	assert.equal(render(h, '\\[images portrait=x640]', items), '\\[images portrait=x640]\n');
	assert.equal(render(h, '[if images][images size=640][/if]', []), '\n');
});

test('remote image sizing respects skip modes, with no sizing applied to ordinary links', () => {
	const h = harness(), items = [media('image', 720, 1280), media('video', 1280, 720, 2)];
	const output = render(h, '[media landscape=800 portrait=x640]', items, 'skipped');
	assert(output.includes('![Image 1|360](')); assert(output.includes('[Video 2](')); assert(!output.includes('![Video'));
	const links = render(h, '[images size=640]', items, 'skipped', { skippedMediaMode: 'links' });
	assert(!links.includes('|640')); assert(links.includes('[Image 1]('));
	assert.equal(render(h, '[media size=640]', items, 'skipped', { skippedMediaMode: 'omit' }), '\n');
	assert(!render(h, '[media size=640]', items, 'failed').includes('![['));
});

for (const option of ['landscape=0', 'portrait=-1', 'size=10001', 'size=640px', 'size=50%', 'size=640x0', 'size=x', 'size=Infinity', 'width=640', 'landscape="640"', 'size=640 size=320', 'video_portrait=300']) {
	test(`rejects invalid image size option ${option}`, () => {
		const h = harness();
		assert.throws(() => h.compileTemplates(h.normalizeSettings({ templateMode: 'custom', noteTemplate: `[images ${option}]`, frontmatterTemplate: '' })));
	});
}

test('media sizing is unavailable in frontmatter and leaves unsized output unchanged', () => {
	const h = harness();
	assert.throws(() => h.compileTemplates(h.normalizeSettings({ templateMode: 'custom', noteTemplate: '', frontmatterTemplate: 'display: "[images landscape=640]"' })), /unavailable/);
	assert.equal(render(h, '[images]', [media('image', 1920, 1080)]), '![[X Posts/attachments/post_123_image_1.jpg]]\n');
});

function videoElement(path = 'X Posts/attachments/post_123_video_1.mp4', width = '640') {
	const attributes = {};
	return { tagName: 'VIDEO', style: {}, attributes, closest: () => ({ getAttribute: name => name === 'src' ? path : width }), setAttribute: (name, value) => { attributes[name] = value; } };
}

test('video rendering applies only safe explicit widths to generated local media', () => {
	const h = harness(), video = videoElement(); h.applyVideoEmbedSize(video);
	assert.equal(video.style.width, '640px'); assert.equal(video.style.height, 'auto'); assert.equal(video.style.maxWidth, '100%');
	assert.equal(video.attributes['data-x-clipper-sized'], 'true');
	for (const element of [videoElement('other.mp4'), videoElement(undefined, '640px'), videoElement(undefined, '0'), videoElement(undefined, '10001'), videoElement(undefined, '20; color:red')]) {
		h.applyVideoEmbedSize(element); assert.deepEqual(element.style, {});
	}
});

test('video sizing follows popout document lifecycle and releases listeners on unload', () => {
	const h = harness(), current = videoElement(), existing = videoElement(undefined, '300');
	const doc = videos => ({ listeners: new Map(), addEventListener(name, fn, capture) { assert.equal(capture, true); this.listeners.set(name, fn); }, removeEventListener(name, fn, capture) { assert.equal(capture, true); assert.equal(this.listeners.get(name), fn); this.listeners.delete(name); }, querySelectorAll: () => videos });
	const main = doc([current]), other = doc([existing]), popout = doc([]), events = {}, cleanup = [];
	let processor;
	const plugin = {
		app: { workspace: { iterateAllLeaves: fn => { fn({ view: { containerEl: { ownerDocument: main } } }); fn({ view: { containerEl: { ownerDocument: other } } }); }, on: (name, callback) => { events[name] = callback; return name; } } },
		registerEvent() {}, registerMarkdownPostProcessor: fn => { processor = fn; }, register: fn => cleanup.push(fn),
	};
	h.registerMediaSizing(plugin, main); assert.equal(current.style.width, '640px'); assert.equal(existing.style.width, '300px');
	events['window-open']({}, { document: popout });
	const loaded = videoElement(undefined, '420'); popout.listeners.get('loadedmetadata')({ target: loaded }); assert.equal(loaded.style.width, '420px');
	const reading = videoElement(undefined, '500'); processor({ querySelectorAll: () => [reading] }); assert.equal(reading.style.width, '500px');
	events['window-close']({}, { document: popout }); assert.equal(popout.listeners.size, 0);
	cleanup.forEach(fn => fn()); assert.equal(main.listeners.size, 0); assert.equal(other.listeners.size, 0);
});

test('preview placeholders include requested widths and ratios without active media resources', () => {
	const h = harness(), settings = h.normalizeSettings({ templateMode: 'custom', noteTemplate: '[images landscape=640 portrait=x640]\n[videos landscape=800 portrait=x600]' });
	const landscape = h.previewData(settings, 'landscape'), portrait = h.previewData(settings, 'portrait');
	const wide = h.preparePreviewMarkdown(h.renderNote(landscape, settings), landscape);
	const tall = h.preparePreviewMarkdown(h.renderNote(portrait, settings), portrait);
	assert(wide.includes('data-preview-width="640"')); assert(wide.includes('data-preview-width="800"')); assert(wide.includes('data-preview-ratio="1280/720"'));
	assert(tall.includes('data-preview-width="360"')); assert(tall.includes('data-preview-ratio="720/1280"'));
	assert(!wide.includes('<img')); assert(!wide.includes('<video')); assert(!wide.includes('![['));
	const unknown = h.previewData(settings, 'unknown');
	assert(h.preparePreviewMarkdown(h.renderNote(unknown, settings), unknown).includes('aspect ratio unknown'));
	assert(!h.preparePreviewMarkdown('<img src="https://example.test/a.jpg">\n![[a"><script>alert(1)</script>.jpg]]').includes('<script>'));
});

test('one preview note compares landscape and portrait using shared image and video sizes', () => {
	const h = harness(), settings = h.normalizeSettings({ templateMode: 'custom', noteTemplate: '[media landscape=640 portrait=x640]', frontmatterTemplate: '' });
	const sample = h.previewData(settings), source = h.renderNote(sample, settings);
	assert(sample.media.find(item => item.kind === 'video').width > sample.media.find(item => item.kind === 'video').height);
	const preview = h.preparePreviewMarkdown(source, sample);
	assert.equal((preview.match(/class="x-clipper-media-preview-group"/g) || []).length, 1);
	assert.equal((preview.match(/class="x-clipper-media-placeholder"/g) || []).length, 2);
	assert(preview.includes('Landscape preview')); assert(preview.includes('Portrait preview'));
	assert(preview.includes('data-preview-width="640"')); assert(preview.includes('data-preview-width="360"'));
	assert(!preview.includes('Video preview')); assert(!preview.includes('example.mp4'));
	assert(source.includes('example.mp4|640]]')); assert(source.includes('example.jpg|360]]'));
	const separated = h.preparePreviewMarkdown(source.replace('\n\n', '\n\n## Separate section\n\n'), sample);
	assert(!separated.includes('x-clipper-media-preview-group'));
	for (const kind of ['image', 'video']) {
		const both = render(h, settings.noteTemplate, [media(kind, 1280, 720, 1), media(kind, 720, 1280, 2)]);
		assert(both.includes('_1.' + (kind === 'image' ? 'jpg' : 'mp4') + '|640]]'));
		assert(both.includes('_2.' + (kind === 'image' ? 'jpg' : 'mp4') + '|360]]'));
	}
});

test('sized templates save without a false unused-media warning', async () => {
	const h = harness(), plugin = new h.Plugin();
	const editor = new h.TemplateEditor(h.app, plugin, new h.Element(), () => {}); editor.load();
	await h.widgets.find(widget => widget.setting === 'Markdown body').input('[media image_landscape=640 video_portrait=x600]');
	await editor.refreshPreview(); await editor.save();
	assert(!h.notices.some(message => message.includes('no media/path variable'))); editor.unload();
});
