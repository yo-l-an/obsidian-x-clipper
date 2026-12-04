import { Plugin, Notice, TFile, TFolder, Platform, addIcon, requestUrl, parseYaml } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { X_ICON_ID, X_ICON_SVG, normalizeSettings, normalizeFolder, normalizeTags, parseManualTags, postTags, record, isValidTag, quotedFolder } from "./constants";
import type { XClipperSettings } from "./constants";
import { XClipperSettingTab } from "./settings-tab";
import { ClipPostModal, ShortLinkModal } from "./modal";
import type { ShortLinkChoice } from "./modal";
import { expandShortLinks, findShortLinks } from "./short-links";
import { parsePostUrl, postUrlError, fetchPostData } from "./post-source";
import type { ClipProgress } from "./modal";
import { downloadMedia } from "./media";
import { compileTemplates, dateProperties, renderFileName, renderNote, previewData } from "./note-template";
import type { CompiledTemplates } from "./note-template";
import { errorMessage } from "./types";
import type { PostData } from "./types";
import { TEMPLATE_EDITOR_VIEW, TemplateEditorModal, TemplateEditorView } from "./template-editor";
import { registerMediaSizing } from "./media-size";
import { parseProtocolClip } from "./protocol";

// Shared by the posts of one batch: the t.co answer and the expansion totals.
type BatchState = { expandShortLinks?: boolean; expanded: number; shortLinks: number };

export default class XClipperPlugin extends Plugin {
	settings = normalizeSettings(undefined);
	private settingsWrite: Promise<void> = Promise.resolve();
	private readonly inProgress = new Set<string>();
	private templateModal?: TemplateEditorModal;
	private openingEditor = false;

	async onload(): Promise<void> {
		await this.loadSettings();
		registerMediaSizing(this);
		this.registerView(TEMPLATE_EDITOR_VIEW, (leaf) => new TemplateEditorView(leaf, this));
		addIcon(X_ICON_ID, X_ICON_SVG);
		this.addRibbonIcon(X_ICON_ID, "Clip post", () => this.openClipPostModal());
		this.addCommand({ id: "clip-post", name: "Clip post", callback: () => this.openClipPostModal() });
		this.addCommand({ id: "edit-note-template", name: "Edit note template", callback: () => { void this.openTemplateEditor(); } });
		this.registerObsidianProtocolHandler("x-clipper", (params) => { void this.clipFromProtocol(params); });
		this.addSettingTab(new XClipperSettingTab(this.app, this));
	}

	async clipFromProtocol(params: Record<string, string | undefined>): Promise<void> {
		const clip = parseProtocolClip(params);
		if (!clip) {
			const input = [params.url, params.text].filter(Boolean).join(" ");
			new Notice(/\/i\/article\/\d+/.test(input) ? `X Clipper: ${postUrlError(input.match(/\S*\/i\/article\/\d+/)?.[0] || "")}` : "X Clipper: no valid X post URL was provided.");
			return;
		}
		try { await this.clipPost(clip.url, clip.open ?? this.settings.openAfterSave, clip.tags); }
		catch (error) { new Notice(`Could not save post: ${errorMessage(error)}`); }
	}

	async openTemplateEditor(): Promise<void> {
		if (this.openingEditor) return;
		this.openingEditor = true;
		let leaf: WorkspaceLeaf | undefined;
		try {
			const existing = this.app.workspace.getLeavesOfType(TEMPLATE_EDITOR_VIEW)[0];
			if (existing) { await this.app.workspace.revealLeaf(existing); return; }
			if (Platform.isDesktopApp) {
				leaf = this.app.workspace.openPopoutLeaf({ size: { width: 1400, height: 950 } });
				await leaf.setViewState({ type: TEMPLATE_EDITOR_VIEW, active: true });
				await this.app.workspace.revealLeaf(leaf);
				return;
			}
		} catch {
			leaf?.detach();
			new Notice("A separate window is unavailable; opening the template editor in a dialog.");
		} finally { this.openingEditor = false; }
		if (!this.templateModal) this.templateModal = new TemplateEditorModal(this.app, this);
		this.templateModal.open();
	}

	onunload(): void {
		this.templateModal?.close();
		this.app.workspace.detachLeavesOfType(TEMPLATE_EDITOR_VIEW);
	}

	async loadSettings(): Promise<void> {
		// Missing or invalid values use defaults in memory; the file is written only
		// when a setting is changed.
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings(): Promise<void> {
		const snapshot: XClipperSettings = JSON.parse(JSON.stringify(this.settings)) as XClipperSettings;
		const write = this.settingsWrite.catch(() => undefined).then(() => this.saveData(snapshot));
		this.settingsWrite = write;
		await write;
	}

	getTopRecentTags(maxTags = 20): string[] {
		const counts = new Map<string, { tag: string; count: number }>();
		for (const entry of this.settings.recentTagHistory) {
			for (const tag of normalizeTags(entry.all).filter(isValidTag)) {
				const key = tag.toLowerCase();
				const current = counts.get(key);
				counts.set(key, { tag: current?.tag || tag, count: (current?.count || 0) + 1 });
			}
		}
		return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, maxTags).map((item) => item.tag);
	}

	async recordTagHistory(manual: string[], auto: string[]): Promise<void> {
		this.settings.lastManualTags = [...manual];
		if (manual.length || auto.length) this.settings.recentTagHistory.push({ manual: [...manual], auto: [...auto], all: normalizeTags([...manual, ...auto]) });
		await this.saveSettings();
	}

	openClipPostModal(): void {
		new ClipPostModal(this.app, (urls, open, tags, progress) => this.clipPosts(urls, open, tags, progress), this.settings.openAfterSave, this.getTopRecentTags(), this.settings.lastManualTags).open();
	}

	async ensureFolderExists(path: string, created: TFolder[]): Promise<void> {
		const folder = normalizeFolder(path);
		if (!folder) return;
		let current = "";
		for (const part of folder.split("/")) {
			current = current ? `${current}/${part}` : part;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (existing) {
				if (!(existing instanceof TFolder)) throw new Error(`A file already occupies the folder path: ${current}`);
				continue;
			}
			try { created.push(await this.app.vault.createFolder(current)); }
			catch (error) { if (!(this.app.vault.getAbstractFileByPath(current) instanceof TFolder)) throw error; }
		}
	}

	private async cleanup(files: TFile[], folders: TFolder[]): Promise<void> {
		let failures = 0;
		for (const file of files) {
			try {
				// Only delete the exact object created by this operation, never a replacement.
				const referenced = Object.values(this.app.metadataCache.resolvedLinks || {}).some((targets) => Object.prototype.hasOwnProperty.call(targets, file.path));
				if (!referenced && this.app.vault.getAbstractFileByPath(file.path) === file) await this.app.vault.delete(file);
			} catch { failures++; }
		}
		for (const folder of [...folders].reverse()) {
			try {
				if (this.app.vault.getAbstractFileByPath(folder.path) === folder && folder.children.length === 0) await this.app.vault.delete(folder);
			} catch { failures++; }
		}
		if (failures) new Notice("Some newly created attachments or empty folders could not be cleaned up.");
	}

	private async findExisting(id: string, folder: string): Promise<TFile | undefined> {
		const idSuffix = new RegExp(`\\(${id}\\)(?: \\d+)?\\.md$`);
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (file.parent?.path !== (folder || "/")) continue;
			const metadata: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter;
			let url = record(metadata).post_url;
			if (typeof url !== "string" && idSuffix.test(file.name)) {
				const content = await this.app.vault.cachedRead(file);
				const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
				if (match) { try { url = record(parseYaml(match[1]) as unknown).post_url; } catch { /* Malformed frontmatter: rely on the file name. */ } }
			}
			if (typeof url === "string") {
				if (parsePostUrl(url)?.statusId === id) return file;
			} else if (idSuffix.test(file.name)) return file;
		}
		return undefined;
	}

	private async savePostAsNote(name: string, folder: string, content: string): Promise<TFile> {
		for (let suffix = 0; suffix < 100; suffix++) {
			const fileName = suffix ? `${name.slice(0, -3)} ${suffix}.md` : name;
			const path = folder ? `${folder}/${fileName}` : fileName;
			if (this.app.vault.getAbstractFileByPath(path)) continue;
			try { return await this.app.vault.create(path, content); }
			catch (error) { if (!this.app.vault.getAbstractFileByPath(path)) throw error; }
		}
		throw new Error("Could not find an unused note filename");
	}

	// With several notes, every link is copied (one per line) and the last note is opened.
	private async afterSave(files: TFile[], settings: XClipperSettings, shouldOpen: boolean): Promise<void> {
		const file = files.at(-1);
		if (!file) return;
		if (settings.copyPathToClipboard) {
			try { await navigator.clipboard.writeText(files.map((item) => `[[${item.path.slice(0, -3)}]]`).join("\n")); }
			catch { new Notice(`${files.length > 1 ? "Notes" : "Note"} saved, but ${files.length > 1 ? "their links" : "its link"} could not be copied to the clipboard.`); }
		}
		if (shouldOpen) {
			try { await this.app.workspace.getLeaf().openFile(file); }
			catch { new Notice("Note saved, but it could not be opened."); }
		}
	}

	askToExpandShortLinks(count: number, inBatch = false): Promise<ShortLinkChoice> {
		return new Promise((resolve) => new ShortLinkModal(this.app, count, resolve, inBatch).open());
	}

	// Leftover t.co links are expanded only with the user's approval (or a remembered
	// choice). The clipped post and its quoted post share one prompt, and in a batch
	// the first answer applies to the rest of the batch.
	private async maybeExpandShortLinks(posts: PostData[], batch?: BatchState): Promise<PostData[]> {
		const links = posts.map(findShortLinks);
		const total = new Set(links.flat()).size;
		if (!total || this.settings.expandShortLinks === "never") return posts;
		if (this.settings.expandShortLinks === "ask" && batch?.expandShortLinks === false) return posts;
		if (this.settings.expandShortLinks === "ask" && batch?.expandShortLinks === undefined) {
			const choice = await this.askToExpandShortLinks(total, Boolean(batch));
			if (batch) batch.expandShortLinks = choice.expand;
			if (choice.remember) {
				this.settings.expandShortLinks = choice.expand ? "always" : "never";
				try { await this.saveSettings(); } catch { new Notice("Could not save the t.co link choice."); }
			}
			if (!choice.expand) return posts;
		}
		let expanded = 0;
		const result: PostData[] = [];
		for (const [index, post] of posts.entries()) {
			if (!links[index].length) { result.push(post); continue; }
			const outcome = await expandShortLinks(post, links[index], (url) => requestUrl({ url, method: "GET", throw: false, headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" } }));
			expanded += outcome.expanded;
			result.push(outcome.post);
		}
		if (batch) { batch.expanded += Math.min(expanded, total); batch.shortLinks += total; }
		else new Notice(`Expanded ${Math.min(expanded, total)} of ${total} t.co ${total === 1 ? "link" : "links"}.`);
		return result;
	}

	// The quoted post's own note: an existing one, or the fully fetched post to save
	// in the "quoted" folder. Undefined keeps the inline card. A clipped note wins
	// over a quoted one; if both exist, the quoted one is upgraded to the clip.
	private async findQuotedPost(post: PostData, settings: XClipperSettings): Promise<{ existing?: TFile; post?: PostData } | undefined> {
		const reference = post.quoteUrl ? parsePostUrl(post.quoteUrl) : undefined;
		if (!settings.saveQuotedPosts || !reference || reference.statusId === post.id) return undefined;
		const clipped = await this.findExisting(reference.statusId, settings.postsFolder);
		const quoted = await this.findExisting(reference.statusId, quotedFolder(settings.postsFolder));
		if (clipped && quoted) {
			new Notice("The quoted post is already clipped; its quoted copy is replaced by the clipped note.");
			await this.upgradeQuotedNote(quoted, clipped, settings);
		}
		if (clipped || quoted) return { existing: clipped ?? quoted };
		try {
			return { post: await fetchPostData(reference, (apiUrl) => requestUrl({ url: apiUrl, method: "GET", throw: false })) };
		} catch (error) {
			new Notice(`Could not fetch the quoted post; it is kept inside the note. ${errorMessage(error)}`);
			return undefined;
		}
	}

	// Points every link to `from` at `to` (embeds, links and link properties alike).
	private async relink(from: TFile, to: TFile): Promise<void> {
		const target = to.path.replace(/\.md$/, "");
		const sources = Object.entries(this.app.metadataCache.resolvedLinks || {})
			.filter(([source, targets]) => source !== from.path && Object.prototype.hasOwnProperty.call(targets, from.path)).map(([source]) => source);
		for (const source of sources) {
			const file = this.app.vault.getAbstractFileByPath(source);
			if (!(file instanceof TFile)) continue;
			await this.app.vault.process(file, (content) => content.replace(/(!?)\[\[([^\]|#^\n]+)((?:[#^|][^\]\n]*)?)\]\]/g, (match: string, bang: string, linkpath: string, rest: string) =>
				this.app.metadataCache.getFirstLinkpathDest(linkpath.trim(), file.path) === from ? `${bang}[[${target}${rest}]]` : match));
		}
	}

	// Replaces a quoted post's note by the clipped note of the same post: links move
	// to the clip, then the quoted note and its now unused attachments go to the trash.
	private async upgradeQuotedNote(quoted: TFile, clipped: TFile, settings: XClipperSettings): Promise<void> {
		try {
			const attachments = `${quotedFolder(settings.postsFolder)}/attachments/`;
			const content = await this.app.vault.cachedRead(quoted);
			const media = [...content.matchAll(/!\[\[([^\]|#^\n]+)/g)]
				.map((match) => this.app.metadataCache.getFirstLinkpathDest(match[1].trim(), quoted.path))
				.filter((file): file is TFile => file instanceof TFile && file.path.startsWith(attachments));
			await this.relink(quoted, clipped);
			await this.app.fileManager.trashFile(quoted);
			for (const file of new Set(media)) {
				const used = Object.entries(this.app.metadataCache.resolvedLinks || {}).some(([source, targets]) => source !== quoted.path && Object.prototype.hasOwnProperty.call(targets, file.path));
				if (!used && this.app.vault.getAbstractFileByPath(file.path) === file) await this.app.fileManager.trashFile(file);
			}
		} catch (error) {
			new Notice(`Could not fully replace the quoted copy of this post. ${errorMessage(error)}`);
		}
	}

	// Saves the quoted post like a clip, with its media in "quoted/attachments".
	// Its own quote (if any) stays an inline card, so this never recurses.
	private async saveQuotedNote(post: PostData, settings: XClipperSettings, compiled: CompiledTemplates, folders: TFolder[]): Promise<{ file: TFile; createdFiles: TFile[] }> {
		const quotedSettings: XClipperSettings = { ...settings, postsFolder: quotedFolder(settings.postsFolder) };
		await this.ensureFolderExists(quotedSettings.postsFolder, folders);
		const batch = await downloadMedia(post, quotedSettings, this.app.vault, (path) => this.ensureFolderExists(path, folders));
		try {
			const savedAt = new Date();
			const content = renderNote({ post, media: batch.items, manualTags: [], autoTags: postTags(post.text, settings), savedAt }, quotedSettings, compiled);
			const file = await this.savePostAsNote(renderFileName(post, savedAt, quotedSettings, compiled), quotedSettings.postsFolder, content);
			return { file, createdFiles: [file, ...batch.createdFiles] };
		} catch (error) {
			await this.cleanup(batch.createdFiles, []);
			throw error;
		}
	}

	// Obsidian keeps one type per property name for the whole vault, so a name first
	// seen with older text values stays "Text". Assign "Date & time" to the
	// properties that hold date variables. Uses Obsidian's internal type manager when
	// available; without it, values are still written in the date & time format.
	private ensureDateTimeProperties(names: string[]): void {
		const manager = (this.app as unknown as { metadataTypeManager?: { setType?: (name: string, type: string) => void; getAssignedType?: (name: string) => string | null | undefined } }).metadataTypeManager;
		if (typeof manager?.setType !== "function") return;
		for (const name of names) {
			try { if (manager.getAssignedType?.(name) !== "datetime") manager.setType(name, "datetime"); }
			catch { /* Type assignment is a display convenience only. */ }
		}
	}

	// Clips links one after another. A single link behaves like clipPost; with several,
	// routine notices are replaced by one summary and the failed links are returned.
	async clipPosts(urls: string[], shouldOpen: boolean, tags: string, progress?: ClipProgress): Promise<string[]> {
		if (urls.length === 1) { await this.clipPost(urls[0], shouldOpen, tags); return []; }
		parseManualTags(tags);
		new Notice(`Clipping ${urls.length} posts...`);
		const files: TFile[] = [];
		const run: BatchState = { expanded: 0, shortLinks: 0 };
		const failed: { url: string; error: string }[] = [];
		let existing = 0;
		for (const [index, url] of urls.entries()) {
			progress?.(index + 1, urls.length);
			try {
				const result = await this.clipPost(url, false, tags, run);
				files.push(result.file);
				if (result.existing) existing++;
			} catch (error) { failed.push({ url, error: errorMessage(error) }); }
		}
		const saved = files.length - existing;
		const parts = [`Saved ${saved} of ${urls.length} posts.`];
		if (existing) parts.push(`${existing} already saved.`);
		if (run.shortLinks) parts.push(`Expanded ${run.expanded} of ${run.shortLinks} t.co ${run.shortLinks === 1 ? "link" : "links"}.`);
		if (failed.length) parts.push(`${failed.length} failed: ${failed.map((item) => `${item.url} (${item.error})`).join("; ")}`);
		new Notice(parts.join(" "), failed.length ? 0 : undefined);
		const settings: XClipperSettings = { ...this.settings, postsFolder: normalizeFolder(this.settings.postsFolder) };
		await this.afterSave(files, settings, shouldOpen);
		return failed.map((item) => item.url);
	}

	// In a batch, routine notices and the open/copy step are left to clipPosts.
	async clipPost(url: string, shouldOpen: boolean, tags: string, run?: BatchState): Promise<{ file: TFile; existing: boolean }> {
		const reference = parsePostUrl(url);
		if (!reference) throw new Error(postUrlError(url));
		const manualTags = parseManualTags(tags);
		if (this.inProgress.has(reference.statusId)) throw new Error("This post is already being saved.");
		this.inProgress.add(reference.statusId);
		const folders: TFolder[] = [];
		const createdFiles: TFile[] = [];
		let committed = false;
		try {
			let settings: XClipperSettings = { ...this.settings, postsFolder: normalizeFolder(this.settings.postsFolder) };
			let compiled;
			try {
				compiled = compileTemplates(settings);
				renderNote(previewData(settings), settings, compiled);
			} catch (error) {
				new Notice(`Invalid saved template; using the default for this clip. ${errorMessage(error)}`);
				settings = { ...settings, templateMode: "default" };
				compiled = compileTemplates(settings);
			}
			if (!run) new Notice("Fetching post data...");
			let post = await fetchPostData(reference, (apiUrl) => requestUrl({ url: apiUrl, method: "GET", throw: false }));
			const existing = await this.findExisting(post.id, settings.postsFolder);
			const quotedCopy = await this.findExisting(post.id, quotedFolder(settings.postsFolder));
			if (quotedCopy) new Notice("This post was saved as a quoted post; it will be upgraded to a full clip.");
			if (existing) {
				if (quotedCopy) await this.upgradeQuotedNote(quotedCopy, existing, settings);
				else if (!run) new Notice("This post is already saved. The existing note was kept unchanged.");
				if (!run) await this.afterSave([existing], settings, shouldOpen);
				return { file: existing, existing: true };
			}
			const quote = await this.findQuotedPost(post, settings);
			let quotedPost = quote?.post;
			[post, quotedPost] = await this.maybeExpandShortLinks([post, ...(quotedPost ? [quotedPost] : [])], run);
			this.ensureDateTimeProperties(dateProperties(compiled));
			await this.ensureFolderExists(settings.postsFolder, folders);
			let quoteNote = quote?.existing;
			if (quotedPost) {
				try {
					const saved = await this.saveQuotedNote(quotedPost, settings, compiled, folders);
					quoteNote = saved.file;
					createdFiles.push(...saved.createdFiles);
				} catch (error) { new Notice(`Could not save the quoted post as a note; it is kept inside the note. ${errorMessage(error)}`); }
			}
			// With its own note, the quoted post's media lives there, not in this post's attachments.
			const ownPost = quoteNote ? { ...post, media: post.media.filter((item) => !item.quoted) } : post;
			const batch = await downloadMedia(ownPost, settings, this.app.vault, (path) => this.ensureFolderExists(path, folders));
			createdFiles.push(...batch.createdFiles);
			const autoTags = postTags(post.text, settings);
			const savedAt = new Date();
			const content = renderNote({ post, media: batch.items, manualTags, autoTags, savedAt, quoteNote: quoteNote?.path }, settings, compiled);
			const file = await this.savePostAsNote(renderFileName(post, savedAt, settings, compiled), settings.postsFolder, content);
			committed = true;
			if (quotedCopy) await this.upgradeQuotedNote(quotedCopy, file, settings);
			const count = (status: "downloaded" | "skipped" | "failed"): number => batch.items.filter((item) => item.status === status).length;
			if (!run) new Notice(`Post saved. Media: ${count("downloaded")} downloaded, ${count("skipped")} skipped, ${count("failed")} failed.`);
			const errors = batch.items.filter((item) => item.status === "failed").map((item) => `${item.kind} ${item.index}: ${item.error}`);
			if (errors.length) new Notice(`Some media${run ? ` of ${post.url}` : ""} could not be saved. ${errors.join("; ")}`);
			try { await this.recordTagHistory(manualTags, autoTags); }
			catch { new Notice("Note saved, but tag history could not be saved."); }
			if (!run) await this.afterSave([file], settings, shouldOpen);
			return { file, existing: false };
		} finally {
			await this.cleanup(committed ? [] : createdFiles, folders);
			this.inProgress.delete(reference.statusId);
		}
	}
}
