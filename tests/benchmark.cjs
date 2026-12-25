// Benchmark of the plugin's local work on a large vault (network answered at once):
// npm run bench (SAVED, OTHER, UPDATE and RUNS set its size). Prints, per scenario,
// the median time, the vault listings and the file reads.
const { harness } = require('./helpers.cjs');
const SAVED = Number(process.env.SAVED || 2000), OTHER = Number(process.env.OTHER || 3000), UPDATE = Number(process.env.UPDATE || 100);
const image = { status: 200, headers: { 'Content-Type': 'image/jpeg' }, arrayBuffer: new ArrayBuffer(16) };

async function vault() {
	const h = harness(), plugin = new h.Plugin(); plugin.settings.copyPathToClipboard = false;
	// Like Obsidian: frontmatter parsed once per file version, vault listing kept.
	const parse = h.app.metadataCache.getFileCache, cache = new WeakMap();
	h.app.metadataCache.getFileCache = file => { const hit = cache.get(file); if (hit && hit.content === file.content) return hit.value; const value = parse(file); cache.set(file, { content: file.content, value }); return value; };
	const counts = { list: 0, read: 0, links: 0 };
	const list = h.vault.getMarkdownFiles; h.vault.getMarkdownFiles = () => { counts.list++; return list(); };
	const read = h.vault.cachedRead; h.vault.cachedRead = f => { counts.read++; return read(f); };
	const links = Object.getOwnPropertyDescriptor(h.app.metadataCache, 'resolvedLinks').get;
	let linkCache, linkStamp = -1;
	Object.defineProperty(h.app.metadataCache, 'resolvedLinks', { get() { counts.links++; const stamp = h.operations.length; if (stamp !== linkStamp) { linkCache = links.call(this); linkStamp = stamp; } return linkCache; }, set(v) {} });
	h.setRequest(async ({ url }) => {
		const id = url.match(/status\/(\d+)/)?.[1];
		if (/api\.(fx|vx)twitter/.test(url)) return { status: 200, json: { tweet: { id, url: `https://x.com/alice/status/${id}`, text: `Post ${id} text`, author: { name: 'Alice', screen_name: 'alice' }, media: { all: [{ type: 'photo', url: `https://pbs.twimg.com/media/m${id}.jpg` }] } } } };
		return image;
	});
	// Obsidian rewrites only the notes linking to a renamed file (from its link index).
	h.app.fileManager.renameFile = async (file, path) => {
		h.operations.push(['rename', file.path, path]); if (h.files.has(path)) throw Error('exists');
		h.files.delete(file.path); file.parent.children = file.parent.children.filter(f => f !== file);
		file.path = path; file.name = path.split('/').pop(); file.basename = file.name.replace(/\.md$/, ''); h.insert(file);
	};
	await plugin.ensureFolderExists('Saved/X/attachments', []); await plugin.ensureFolderExists('Other', []);
	for (let i = 0; i < SAVED; i++) {
		const id = String(100000 + i);
		h.insert(new h.TFile(`Saved/X/attachments/post_${id}_image_1.jpg`, new ArrayBuffer(16)));
		h.insert(new h.TFile(`Saved/X/Post ${id} text.md`, `---\npost_url: https://x.com/alice/status/${id}\ntags: [a, b]\ndate_saved: 2026-01-01T10:00:00\nauthor_handle: alice\n---\n\nPost ${id} text\n\n![[Saved/X/attachments/post_${id}_image_1.jpg]]\n`));
	}
	for (let i = 0; i < OTHER; i++) h.insert(new h.TFile(`Other/Note ${i}.md`, `---\ntags: [x]\n---\nSome text [[Other/Note ${(i + 1) % OTHER}]]\n`));
	// Obsidian's metadata cache is already filled when you clip.
	for (const file of list()) h.app.metadataCache.getFileCache(file);
	return { h, plugin, counts };
}

async function measure(name, fn) {
	const runs = [];
	let last;
	for (let i = 0; i < Number(process.env.RUNS || 5); i++) {
		const { h, plugin, counts } = await vault();
		global.gc?.(); const heap = process.memoryUsage().heapUsed;
		const start = process.hrtime.bigint();
		await fn(h, plugin);
		runs.push(Number(process.hrtime.bigint() - start) / 1e6);
		last = { heapMB: Math.round((process.memoryUsage().heapUsed - heap) / 104857.6) / 10, listings: counts.list, reads: counts.read };
	}
	runs.sort((a, b) => a - b);
	console.log(JSON.stringify({ name, ms: Math.round(runs[Math.floor(runs.length / 2)] * 10) / 10, ...last }));
}

(async () => {
	await measure('clip already-saved post (kept)', async (h, plugin) => { await plugin.clipPost(`https://x.com/alice/status/${100000 + Math.floor(SAVED / 2)}`, false, ''); });
	await measure('clip new post', async (h, plugin) => { await plugin.clipPost('https://x.com/alice/status/999001', false, ''); });
	await measure('clip batch of 20 new posts', async (h, plugin) => { await plugin.clipPosts(Array.from({ length: 20 }, (_, i) => `https://x.com/alice/status/${999100 + i}`), false, ''); });
	await measure(`update ${UPDATE} saved posts`, async (h, plugin) => {
		plugin.askToUpdateSavedPosts = async list => ({ notes: list.slice(0, UPDATE), media: { images: false, videos: false, covers: false } });
		await plugin.updateSavedPosts();
	});
	await measure('open update dialog (list saved notes)', async (h, plugin) => { plugin.askToUpdateSavedPosts = async () => null; await plugin.updateSavedPosts(); });
	await measure('remove a media (url, all notes searched)', async (h, plugin) => {
		const note = h.vault.getAbstractFileByPath('Saved/X/Post 100001 text.md');
		await plugin.excludeMedia([note], { url: 'https://pbs.twimg.com/media/m100001.jpg' });
	});
})();
