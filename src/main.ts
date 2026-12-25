import { Plugin, Notice, TFile, TFolder, Platform, addIcon, requestUrl, parseYaml, stringifyYaml, moment } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { DEFAULT_LABELS, X_ICON_ID, X_ICON_SVG, normalizeSettings, normalizeFolder, normalizeTags, parseManualTags, postTags, record, isValidTag, quotedFolder } from "./constants";
import type { XClipperSettings } from "./constants";
import { XClipperSettingTab } from "./settings-tab";
import { recentNoteTags, vaultTags } from "./tag-suggest";
import { ClipPostModal, ExistingPostModal, ShareTagsModal, ShortLinkModal } from "./modal";
import { UpdateSavedPostsModal } from "./update-modal";
import type { UpdateChoice } from "./update-modal";
import type { ClipRequest, ShortLinkChoice } from "./modal";
import { expandShortLinks, findShortLinks } from "./short-links";
import { fetchLinkPreview } from "./link-cover";
import { registerTabs } from "./tabs";
import { inBackground, setInBackground, wentToBackground } from "./app-state";
import { parsePostUrl, postUrlError, fetchPostData, fetchThreadIds, withScheme } from "./post-source";
import { EXCLUDED_MEDIA_PROPERTY, attachmentLabel, excludedFrom, excludedKey, isMediaUrl, mediaUrlKey, namesMedia, readExcluded, replaceMediaReferences, stillExcluded } from "./excluded-media";
import { ExcludeMediaModal } from "./exclude-media-modal";
import type { NoteMedia } from "./exclude-media-modal";
import { capitalize, isPostNotFound, isTemporaryError, noteError, plainReason } from "./errors";
import type { PostRequest } from "./post-source";
import { RESUME_DELAY, attachmentsFolder, downloadMedia, downloadStill, existingFile } from "./media";
import type { DownloadOptions, ObserveVideo } from "./media";
import { ClipProgressModal, ClipProgressPanel, downloadNotices } from "./progress";
import type { ClipProgress } from "./progress";
import { ERRORS_PROPERTY, excludedMark, compileTemplates, coverSource, coverWantsLinkPreview, dateProperties, renderFileName, renderNote, previewData, noteCover, THREAD_SEPARATOR } from "./note-template";
import type { CompiledTemplates } from "./note-template";
import { errorMessage } from "./types";
import type { NoteData, PostData, PostReference, ThreadPost } from "./types";
import { TEMPLATE_EDITOR_VIEW, TemplateEditorModal, TemplateEditorView } from "./template-editor";
import { registerMediaSizing } from "./media-size";
import { parseProtocolClip } from "./protocol";
import { isPending, isTrue, PENDING_OPTIONS_PROPERTY, PENDING_PROPERTY, pendingOptions, propertyTime, readPendingOptions, UNAVAILABLE_PROPERTY } from "./update-filter";
import type { ClipOptions } from "./update-filter";
import type { NoteFacts, UpdateMedia } from "./update-filter";

// Thrown when a post is already being saved; a batch uses it to recognize two
// links to the same thread.
class InProgressError extends Error {
	constructor(readonly postId: string) { super("This post is already being saved."); }
}

// Totals of one batch, shown in its summary notice. `expand` keeps the answer to
// the t.co question for the rest of the run; `updating` marks an update of the
// saved posts (no tags are typed, so the tag history is left alone).
// At most this many tags under the Tags field; the field shows three lines of them.
const SUGGESTED_TAGS = 60;
// Updating saved posts: how many posts are fetched from X at the same time, and
// how many notes ahead of the one being saved.
const FETCH_WORKERS = 3;
const FETCH_AHEAD = 6;
// `refreshed`: the quoted posts whose notes this update already rewrote.
type BatchState = { expanded: number; shortLinks: number; expand?: boolean; updating?: boolean; media?: UpdateMedia; refreshed?: Set<string> };
type ShortLinkSlot = { clip: number; post: PostData; set: (post: PostData) => void };
type Templates = { settings: XClipperSettings; compiled: CompiledTemplates };
// The note of a saved post, found by "Update saved posts", with what its filters look at.
type SavedNote = { file: TFile; label: string; url: string; thread: boolean; facts: NoteFacts };
// A fetched post waiting to be saved, with its quoted post (fetched or already saved).
// `existing` is the post's note when it was clipped before and is to be updated.
// For a thread, `post` is its first post and `thread` the rest, in order, each
// with its own quoted post.
type ThreadPart = { post: PostData; quote?: QuoteRef };
// `issue`: why the quoted post could not be loaded (it then stays a card).
// `copy`: `existing` is the post's note in "quoted", rewritten when the post
// quoting it is updated.
type QuoteRef = { existing?: TFile; post?: PostData; issue?: string; copy?: PostReference };
// `issues`: what went wrong while preparing it, for the errors property.
// `placeholder`: the clip's pending note (see startNote). `incomplete`, once
// saved: some media failed for a passing reason.
type PreparedClip = { url: string; post: PostData; thread: ThreadPart[]; existing?: TFile; placeholder?: TFile; pendingOptions?: string[]; quote?: QuoteRef; manualTags: string[]; settings: XClipperSettings; compiled: CompiledTemplates; issues: string[]; incomplete?: boolean };
// A clip's pending note; `kept`: there before the clip (not created by it);
// `folders`: those created for it, removed with it when empty; `options`: its
// pending_options (see pendingOptions).
type Started = { id: string; note: TFile; kept: boolean; folders: TFolder[]; options: string[] };
// A pending note is tried again at most this many times until Obsidian restarts.
const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

// The post and its thread, the media the user removed from the note marked excluded.
function withoutExcluded<Part extends { post: PostData }>(post: PostData, thread: Part[], excluded: readonly string[]): { post: PostData; thread: Part[] } {
	if (!excluded.length) return { post, thread };
	const isExcluded = excludedFrom(excluded);
	const keep = (item: PostData): PostData => ({ ...item, media: item.media.map((media) => isExcluded(item.id, media) ? { ...media, excluded: true } : media) });
	return { post: keep(post), thread: thread.map((part) => ({ ...part, post: keep(part.post) })) };
}

const PENDING_ATTEMPTS = 3;

// The media an update does not download again.
function keptMedia(media: UpdateMedia | undefined): { images: boolean; videos: boolean; missing?: boolean } | undefined {
	if (media?.missing) return { images: true, videos: true, missing: true };
	return media ? { images: !media.images, videos: !media.videos } : undefined;
}
// Whether a saved note's errors property lists a failed download.
function failedDownloads(facts: NoteFacts): boolean {
	const key = Object.keys(facts.properties).find((name) => name.toLowerCase() === ERRORS_PROPERTY);
	const value: unknown = key === undefined ? undefined : facts.properties[key];
	return (Array.isArray(value) ? value : [value]).some((line) => typeof line === "string" && / not downloaded: /.test(line));
}
// Whether an update keeps the cover's still image the note already has.
function keptCover(media: UpdateMedia | undefined): boolean {
	return media ? media.missing === true || !media.covers : false;
}

export default class XClipperPlugin extends Plugin {
	settings = normalizeSettings(undefined);
	private settingsWrite: Promise<void> = Promise.resolve();
	private readonly inProgress = new Set<string>();
	// Clips running now with a pending note, by the ID of the post in their link;
	// and how many times each pending note was tried again since Obsidian started.
	private readonly active = new Set<string>();
	private readonly resumeAttempts = new Map<string, number>();
	private resumingPending = false;
	private readonly trash = (file: TFile): Promise<void> => this.app.fileManager.trashFile(file);
	private updatingSavedPosts = false;
	// While saved posts are updated: what was fetched from X, by post ID, so that
	// fetching ahead (in parallel) and saving (one note after the other) share it.
	private fetched?: { posts: Map<string, Promise<PostData>>; threads: Map<string, Promise<string[]>> };
	// The saved notes by post ID, per folder, while a clip, a batch or an update
	// runs: the folder is listed once instead of at every lookup. The plugin's
	// own new notes are added to it; a note gone meanwhile is skipped.
	// A folder's first lookup is a plain scan, which stops at the note found; the
	// folder is indexed from its second one.
	private noteIndex?: Map<string, Promise<Map<string, TFile[]>> | "scanned">;
	private noteIndexUsers = 0;
	private templateModal?: TemplateEditorModal;
	private openingEditor = false;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.app.workspace.onLayoutReady(() => { void this.resumePending(); });
		registerMediaSizing(this);
		registerTabs(this);
		this.registerView(TEMPLATE_EDITOR_VIEW, (leaf) => new TemplateEditorView(leaf, this));
		addIcon(X_ICON_ID, X_ICON_SVG);
		this.addRibbonIcon(X_ICON_ID, "Clip post", () => this.openClipPostModal());
		this.addCommand({ id: "clip-post", name: "Clip post", callback: () => this.openClipPostModal() });
		this.addCommand({ id: "update-saved-posts", name: "Update saved posts", callback: () => { void this.updateSavedPosts(); } });
		this.addCommand({ id: "retry-failed-downloads", name: "Retry failed downloads", callback: () => { void this.retryFailedDownloads(); } });
		this.addCommand({ id: "edit-note-template", name: "Edit note template", callback: () => { void this.openTemplateEditor(); } });
		this.addCommand({ id: "remove-media", name: "Remove media from this post", checkCallback: (checking) => {
			const note = this.app.workspace.getActiveFile();
			if (!note || !this.isPostNote(note)) return false;
			if (!checking) void this.chooseMediaToRemove(note);
			return true;
		} });
		this.registerMediaMenus();
		this.watchBackground();
		this.registerObsidianProtocolHandler("x-clipper", (params) => { void this.clipFromProtocol(params); });
		this.addSettingTab(new XClipperSettingTab(this.app, this));
	}

	// On mobile, switching to another app cuts Obsidian's connections: what failed
	// meanwhile is finished once it is back (see resumable and resumePending).
	// Android's WebView reports it as a visibility change; the app shell also
	// sends "pause" and "resume".
	private watchBackground(): void {
		if (!Platform.isMobileApp) return;
		const background = (value: boolean): void => {
			const back = !value && inBackground();
			setInBackground(value);
			// The connection takes a moment to come back.
			if (back) window.setTimeout(() => { void this.resumePending(); }, RESUME_DELAY);
		};
		const doc = activeDocument;
		const update = (): void => background(doc.visibilityState === "hidden");
		const pause = (): void => background(true);
		const resume = (): void => background(false);
		update();
		doc.addEventListener("visibilitychange", update);
		doc.addEventListener("pause", pause);
		doc.addEventListener("resume", resume);
		this.register(() => {
			doc.removeEventListener("visibilitychange", update);
			doc.removeEventListener("pause", pause);
			doc.removeEventListener("resume", resume);
			setInBackground(false);
		});
	}

	async clipFromProtocol(params: Record<string, string | undefined>): Promise<void> {
		const clip = parseProtocolClip(params);
		if (!clip) {
			const input = [params.url, params.text].filter(Boolean).join(" ");
			new Notice(/\/i\/article\/\d+/.test(input) ? `X Clipper: ${postUrlError(input.match(/\S*\/i\/article\/\d+/)?.[0] || "")}` : "X Clipper: no valid X post URL was provided.");
			return;
		}
		let tags = clip.tags;
		if (this.settings.askTagsOnShare) {
			const typed = await new Promise<string | null>((resolve) => new ShareTagsModal(this.app, this.recentTags(), resolve).open());
			if (typed === null) return;
			// The link's own tags (if any) are kept with the typed ones.
			tags = [clip.tags, typed].filter((value) => value.trim()).join(" ");
		}
		try { await this.clipPost(clip.url, clip.open ?? this.settings.openAfterSave, tags, clip.thread ?? this.settings.clipThreads); }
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

	// Tags offered under the Tags field (as many as fit in three lines): the last
	// ones typed, then those of the latest saved posts (read from the notes, so
	// they survive a settings reset), then the most used in the stored history,
	// then the vault's tags, most used first.
	recentTags(): string[] {
		let fromNotes: string[] = [];
		try { fromNotes = recentNoteTags(this.app, this.settings.postsFolder); } catch { /* The stored history still works. */ }
		let fromVault: string[] = [];
		try { fromVault = vaultTags(this.app); } catch { /* The other suggestions still work. */ }
		return normalizeTags([...this.settings.lastManualTags, ...fromNotes, ...this.getTopRecentTags(), ...fromVault]).filter(isValidTag).slice(0, SUGGESTED_TAGS);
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

	// `prefill` fills the dialog with the links that failed and the choices made for them.
	openClipPostModal(prefill?: ClipRequest): void {
		const submit = (request: ClipRequest): void => { void this.clipFromDialog(request); };
		// The translation toggle shows only with translations on.
		const translationFirst = this.settings.translatePosts ? prefill?.translationFirst ?? this.settings.translationFirst : undefined;
		new ClipPostModal(this.app, submit, prefill?.shouldOpen ?? this.settings.openAfterSave, this.recentTags(), prefill?.thread ?? this.settings.clipThreads, prefill?.urls.join("\n") ?? "", prefill?.tags ?? "", translationFirst).open();
	}

	// Runs a clip from the dialog behind a progress dialog (a notice once that is
	// closed). Links that failed open the clip dialog again.
	private async clipFromDialog(request: ClipRequest): Promise<void> {
		const panel = new ClipProgressPanel();
		const progress = new ClipProgressModal(this.app, panel, request.urls.length);
		progress.open();
		let failed: string[];
		try { failed = await this.clipPosts(request.urls, request.shouldOpen, request.tags, panel.report, request.thread, request.translationFirst); }
		catch (error) { new Notice(`Could not save post: ${errorMessage(error)}`); failed = request.urls; }
		finally { progress.end(); }
		if (failed.length) this.openClipPostModal({ ...request, urls: failed });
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
				if (!referenced && this.app.vault.getAbstractFileByPath(file.path) === file) await this.app.fileManager.trashFile(file);
			} catch { failures++; }
		}
		for (const folder of [...folders].reverse()) {
			try {
				if (this.app.vault.getAbstractFileByPath(folder.path) === folder && folder.children.length === 0) await this.app.fileManager.trashFile(folder);
			} catch { failures++; }
		}
		if (failures) new Notice("Some newly created attachments or empty folders could not be cleaned up.");
	}

	private async findExisting(id: string, folder: string, skip?: TFile): Promise<TFile | undefined> {
		const key = folder || "/";
		const here = (file: TFile): boolean => file !== skip && file.parent?.path === key && this.app.vault.getAbstractFileByPath(file.path) === file;
		const known = this.noteIndex?.get(key);
		if (this.noteIndex && known) {
			// Built once: lookups made meanwhile wait for it.
			let built = known;
			if (built === "scanned") { built = this.indexFolder(key); this.noteIndex.set(key, built); }
			for (const file of (await built).get(id) ?? []) if (here(file) && await this.notePostId(file) === id) return file;
			return undefined;
		}
		this.noteIndex?.set(key, "scanned");
		const idSuffix = new RegExp(`\\(${id}\\)(?: \\d+)?\\.md$`);
		for (const file of this.app.vault.getMarkdownFiles()) {
			// Only notes whose name or link holds the ID are looked at closely.
			if (file.parent?.path !== key || (!file.name.includes(id) && !this.postUrl(file)?.includes(id)) || !here(file)) continue;
			if (await this.notePostId(file, idSuffix.test(file.name)) === id) return file;
		}
		return undefined;
	}

	// The folder's notes by the post ID their link or name holds (checked by
	// findExisting for the note it returns).
	private async indexFolder(key: string): Promise<Map<string, TFile[]>> {
		const byId = new Map<string, TFile[]>();
		const add = (id: string | undefined, file: TFile): void => { if (id) byId.set(id, [...byId.get(id) ?? [], file]); };
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (file.parent?.path !== key) continue;
			const url = this.postUrl(file);
			add(url ? /\/(?:status|article)\/(\d+)/.exec(url)?.[1] : undefined, file);
			const named = /\((\d+)\)(?: \d+)?\.md$/.exec(file.name)?.[1];
			if (named && !url?.includes(named)) add(named, file);
		}
		return byId;
	}

	private postUrl(file: TFile): string | undefined {
		const url = record(this.app.metadataCache.getFileCache(file)?.frontmatter).post_url;
		return typeof url === "string" ? url : undefined;
	}

	// The post a note is of: its post_url property, else the post ID at the end
	// of its file name ("… (ID).md"). Such a note is read when Obsidian has not
	// indexed its properties yet. `content`: the note's text, when known.
	private async notePostId(file: TFile, named = /\(\d+\)(?: \d+)?\.md$/.test(file.name), content?: string): Promise<string | undefined> {
		let url = record(this.app.metadataCache.getFileCache(file)?.frontmatter).post_url;
		if (typeof url !== "string" && (named || content !== undefined)) {
			const match = (content ?? await this.app.vault.cachedRead(file)).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
			if (match) { try { url = record(parseYaml(match[1]) as unknown).post_url; } catch { /* Malformed frontmatter: rely on the file name. */ } }
		}
		if (typeof url === "string") return parsePostUrl(url)?.statusId ?? undefined;
		return /\((\d+)\)(?: \d+)?\.md$/.exec(file.name)?.[1];
	}

	// Runs `work` with the saved notes indexed (see noteIndex).
	private async withNoteIndex<T>(work: () => Promise<T>): Promise<T> {
		if (!this.noteIndexUsers++) this.noteIndex = new Map();
		try { return await work(); }
		finally { if (!--this.noteIndexUsers) this.noteIndex = undefined; }
	}

	// After an update, gives the note the file name a new clip would get, in the
	// folder it is in now. Obsidian updates the links to it. A name that is taken
	// gets a number, as for new notes; a note already named that way is left alone.
	private async renameNote(file: TFile, name: string): Promise<void> {
		const folder = file.parent && file.parent.path !== "/" ? file.parent.path : "";
		const base = name.slice(0, -3);
		if (file.name === name || new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\d+\\.md$`).test(file.name)) return;
		for (let suffix = 0; suffix < 100; suffix++) {
			const fileName = suffix ? `${base} ${suffix}.md` : name;
			const path = folder ? `${folder}/${fileName}` : fileName;
			if (this.app.vault.getAbstractFileByPath(path)) continue;
			try { await this.app.fileManager.renameFile(file, path); }
			catch (error) { new Notice(`Note updated, but it could not be renamed. ${errorMessage(error)}`); }
			return;
		}
	}

	private async savePostAsNote(name: string, folder: string, content: string): Promise<TFile> {
		for (let suffix = 0; suffix < 100; suffix++) {
			const fileName = suffix ? `${name.slice(0, -3)} ${suffix}.md` : name;
			const path = folder ? `${folder}/${fileName}` : fileName;
			if (this.app.vault.getAbstractFileByPath(path)) continue;
			let file: TFile;
			try { file = await this.app.vault.create(path, content); }
			catch (error) { if (!this.app.vault.getAbstractFileByPath(path)) throw error; continue; }
			const built = this.noteIndex?.get(file.parent?.path ?? "/");
			if (built && built !== "scanned") {
				const [byId, id] = await Promise.all([built, this.notePostId(file, false, content)]);
				if (id) byId.set(id, [...byId.get(id) ?? [], file]);
			}
			return file;
		}
		throw new Error("Could not find an unused note filename");
	}

	// With several notes, every link is copied (one per line) and the last note is opened.
	// A clip that went on while Obsidian was in the background (the user switched
	// apps) doesn't open it: the user stays where they are, and a notice offers it.
	private async afterSave(files: TFile[], settings: XClipperSettings, shouldOpen: boolean, started = Date.now()): Promise<void> {
		const file = files.at(-1);
		if (!file) return;
		if (settings.copyPathToClipboard) {
			try { await navigator.clipboard.writeText(files.map((item) => `[[${item.path.slice(0, -3)}]]`).join("\n")); }
			catch { new Notice(`${files.length > 1 ? "Notes" : "Note"} saved, but ${files.length > 1 ? "their links" : "its link"} could not be copied to the clipboard.`); }
		}
		if (shouldOpen && wentToBackground(started)) {
			const notice = new Notice(`Saved “${file.basename}”.`, 10000);
			const open = notice.messageEl.createEl("button", { cls: "mod-cta x-clipper-update-retry", text: "Open" });
			open.addEventListener("click", (event) => {
				event.stopPropagation();
				notice.hide();
				void this.app.workspace.getLeaf().openFile(file).catch(() => new Notice("The note could not be opened."));
			});
		} else if (shouldOpen) {
			try { await this.app.workspace.getLeaf().openFile(file); }
			catch { new Notice("Note saved, but it could not be opened."); }
		}
	}

	askToUpdateExisting(notes: TFile[], inBatch = false): Promise<boolean> {
		return new Promise((resolve) => new ExistingPostModal(this.app, notes.map((note) => note.basename), inBatch, resolve).open());
	}

	askToExpandShortLinks(count: number, posts?: number): Promise<ShortLinkChoice> {
		return new Promise((resolve) => new ShortLinkModal(this.app, count, resolve, posts).open());
	}

	// Leftover t.co links are expanded only with the user's approval (or a remembered
	// choice). Each prepared clip holds its post, quoted post and thread posts; all share
	// one prompt, so a batch is asked once with its total count.
	private async maybeExpandShortLinks(clips: PreparedClip[], run?: BatchState): Promise<void> {
		// Every post of every clip, with a way to put its expanded copy back.
		type Slot = ShortLinkSlot;
		const slots: Slot[] = clips.flatMap((clip, index): Slot[] => [
			{ clip: index, post: clip.post, set: (post) => { clip.post = post; } },
			...(clip.quote?.post ? [{ clip: index, post: clip.quote.post, set: (post: PostData) => { if (clip.quote) clip.quote.post = post; } }] : []),
			...clip.thread.flatMap((part): Slot[] => [
				{ clip: index, post: part.post, set: (next) => { part.post = next; } },
				...(part.quote?.post ? [{ clip: index, post: part.quote.post, set: (next: PostData) => { if (part.quote) part.quote.post = next; } }] : []),
			]),
		]);
		await this.expandShortLinksIn(slots, run);
	}
	private async expandShortLinksIn(slots: ShortLinkSlot[], run?: BatchState): Promise<void> {
		const links = slots.map((slot) => findShortLinks(slot.post));
		const total = new Set(links.flat()).size;
		if (!total || this.settings.expandShortLinks === "never") return;
		if (this.settings.expandShortLinks === "ask") {
			let expand = run?.expand;
			if (expand === undefined) {
				const posts = new Set(slots.filter((_slot, index) => links[index].length).map((slot) => slot.clip)).size;
				const choice = await this.askToExpandShortLinks(total, run ? posts : undefined);
				if (choice.remember) {
					this.settings.expandShortLinks = choice.expand ? "always" : "never";
					try { await this.saveSettings(); } catch { new Notice("Could not save the t.co link choice."); }
				}
				expand = choice.expand;
				if (run) run.expand = expand;
			}
			if (!expand) return;
		}
		let expanded = 0;
		const request = (url: string) => requestUrl({ url, method: "GET", throw: false, headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" } });
		for (const [index, slot] of slots.entries()) {
			if (!links[index].length) continue;
			const outcome = await expandShortLinks(slot.post, links[index], request);
			expanded += outcome.expanded;
			slot.set(outcome.post);
		}
		expanded = Math.min(expanded, total);
		if (run) { run.expanded += expanded; run.shortLinks += total; }
		else new Notice(`Expanded ${expanded} of ${total} t.co ${total === 1 ? "link" : "links"}.`);
	}

	// The quoted post's own note: an existing one, or the fully fetched post to save
	// in the "quoted" folder. Undefined keeps the inline card. A clipped note wins
	// over a quoted one; if both exist, the quoted one is upgraded to the clip.
	private async findQuotedPost(post: PostData, settings: XClipperSettings): Promise<QuoteRef | undefined> {
		const reference = post.quoteUrl ? parsePostUrl(post.quoteUrl) : undefined;
		if (!settings.saveQuotedPosts || !reference || reference.statusId === post.id) return undefined;
		const clipped = await this.findExisting(reference.statusId, settings.postsFolder);
		const quoted = await this.findExisting(reference.statusId, quotedFolder(settings.postsFolder));
		if (clipped && quoted) {
			new Notice("The quoted post is already clipped; its quoted copy is replaced by the clipped note.");
			await this.upgradeQuotedNote(quoted, clipped, settings);
		}
		if (clipped || quoted) return { existing: clipped ?? quoted, ...(clipped ? {} : { copy: reference }) };
		try {
			return { post: await this.fetchPost(reference, (apiUrl) => requestUrl({ url: apiUrl, method: "GET", throw: false })) };
		} catch (error) {
			new Notice(`Could not fetch the quoted post; it is kept inside the note. ${errorMessage(error)}`);
			return { issue: plainReason(error) };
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
			// Other notes can link to the quoted copy's images (e.g. their cover
			// property); point them to the clip's copy of the same file when it has one.
			const clippedAttachments = settings.postsFolder ? `${settings.postsFolder}/attachments/` : "attachments/";
			for (const file of new Set(media)) {
				const copy = this.app.vault.getAbstractFileByPath(`${clippedAttachments}${file.name}`);
				if (copy instanceof TFile && copy !== file) await this.relink(file, copy);
			}
			for (const file of new Set(media)) {
				const used = Object.entries(this.app.metadataCache.resolvedLinks || {}).some(([source, targets]) => source !== quoted.path && Object.prototype.hasOwnProperty.call(targets, file.path));
				if (!used && this.app.vault.getAbstractFileByPath(file.path) === file) await this.app.fileManager.trashFile(file);
			}
		} catch (error) {
			new Notice(`Could not fully replace the quoted copy of this post. ${errorMessage(error)}`);
		}
	}

	// The note's tags property, as a list.
	// "Remove from post" in the menus of a post's media: its file (file explorer,
	// embedded image), its link (a download that failed or was skipped), or the
	// editor line that shows it.
	private registerMediaMenus(): void {
		const title = "Remove from post, never download";
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
			if (!(file instanceof TFile) || !this.isPostAttachment(file)) return;
			const notes = this.notesShowing(file);
			if (notes.length) menu.addItem((item) => item.setTitle(title).setIcon("image-off").onClick(() => { void this.excludeMedia(notes, { attachment: file }); }));
		}));
		this.registerEvent(this.app.workspace.on("url-menu", (menu, url) => {
			const note = this.app.workspace.getActiveFile();
			// Not for the link of a media already removed (its mark).
			if (note && isMediaUrl(url) && this.isPostNote(note) && !this.excludedMedia(note).map(excludedKey).includes(mediaUrlKey(url) ?? "")) menu.addItem((item) => item.setTitle(title).setIcon("image-off").onClick(() => { void this.excludeMedia([note], { url }); }));
		}));
		this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
			const note = info.file;
			if (!note || !this.isPostNote(note)) return;
			const media = this.mediaIn(editor.getLine(editor.getCursor().line), note)[0];
			if (media) menu.addItem((item) => item.setTitle(`${title} (${media.label})`).setIcon("image-off").onClick(() => { void media.remove(); }));
		}));
	}

	// A file X Clipper downloaded for a post, in the attachments folder of the
	// posts folder or of its "quoted" folder.
	private isPostAttachment(file: TFile): boolean {
		const folders = [this.settings, { ...this.settings, postsFolder: quotedFolder(this.settings.postsFolder) }].map(attachmentsFolder);
		return /^post_\d+_/.test(file.basename) && folders.includes(file.parent?.path ?? "");
	}

	// A note in the posts folder or its "quoted" folder: other notes of the vault
	// never get the plugin's media menus.
	private isPostNote(file: TFile): boolean {
		if (file.extension !== "md") return false;
		const folder = this.settings.postsFolder;
		return [folder || "/", quotedFolder(folder)].includes(file.parent?.path ?? "");
	}

	// The saved posts' notes that embed or link to the file.
	private notesShowing(file: TFile): TFile[] {
		return Object.entries(this.app.metadataCache.resolvedLinks || {})
			.filter(([, targets]) => Object.prototype.hasOwnProperty.call(targets, file.path))
			.map(([source]) => this.app.vault.getAbstractFileByPath(source))
			.filter((note): note is TFile => note instanceof TFile && this.isPostNote(note));
	}

	// The saved posts' notes that link to a media on X (by the ID in its URL).
	private async notesLinking(key: string): Promise<TFile[]> {
		const notes: TFile[] = [];
		for (const note of this.app.vault.getMarkdownFiles()) {
			if (!this.isPostNote(note)) continue;
			const content = await this.app.vault.cachedRead(note);
			if (this.mediaIn(content.replace(FRONTMATTER, ""), note).some((media) => media.key === key)) notes.push(note);
		}
		return notes;
	}

	// The media shown by a piece of the note: its downloaded files, then its links to media on X.
	private mediaIn(text: string, note: TFile): NoteMedia[] {
		const found: NoteMedia[] = [];
		const seen = new Set<string>();
		for (const match of text.matchAll(/!\[\[([^\]|#^\n]+)/g)) {
			const file = this.app.metadataCache.getFirstLinkpathDest(match[1].trim(), note.path);
			if (!(file instanceof TFile) || !this.isPostAttachment(file) || seen.has(file.path)) continue;
			seen.add(file.path);
			found.push({ key: file.basename, label: attachmentLabel(file.basename), detail: file.name, remove: () => this.excludeMedia([note], { attachment: file }) });
		}
		for (const match of text.matchAll(/\[((?:[^\]\\]|\\.)*)\]\(<?(https?:\/\/[^)\s>]+)>?\)/g)) {
			const url = match[2];
			const key = mediaUrlKey(url);
			// A mark of a media already removed ("*Image 2 (excluded from downloads)*") is not offered.
			if (!key || !isMediaUrl(url) || seen.has(key) || /^\*.*\*$/.test(match[1])) continue;
			seen.add(key);
			found.push({ key, label: match[1].replace(/\\(.)/g, "$1") || "Media", detail: "Not downloaded", remove: () => this.excludeMedia([note], { url }) });
		}
		return found;
	}

	private async chooseMediaToRemove(note: TFile): Promise<void> {
		const content = await this.app.vault.cachedRead(note);
		const media = this.mediaIn(content.replace(FRONTMATTER, ""), note);
		// The media of the quoted posts' notes it embeds, removed from those notes.
		for (const match of content.matchAll(/!\[\[([^\]|#^\n]+)/g)) {
			const quoted = this.app.metadataCache.getFirstLinkpathDest(match[1].trim(), note.path);
			if (!(quoted instanceof TFile) || quoted === note || !this.isPostNote(quoted)) continue;
			const text = (await this.app.vault.cachedRead(quoted)).replace(FRONTMATTER, "");
			media.push(...this.mediaIn(text, quoted).filter((item) => !media.some((other) => other.key === item.key)).map((item) => ({ ...item, label: `Quoted post, ${item.label.charAt(0).toLowerCase()}${item.label.slice(1)}` })));
		}
		if (!media.length) { new Notice("This note shows no media of the post."); return; }
		new ExcludeMediaModal(this.app, media).open();
	}

	// Removes one of the post's media from every saved post's note that shows it,
	// adds it to their excluded_media property so that it is never downloaded
	// again, and trashes its file.
	async excludeMedia(from: TFile[], target: { attachment?: TFile; url?: string }): Promise<void> {
		const path = target.attachment?.path;
		const key = target.attachment ? target.attachment.basename : target.url ? mediaUrlKey(target.url) : undefined;
		if (!key) return;
		const label = target.attachment ? attachmentLabel(target.attachment.basename) : "Media";
		const notes = [...new Set([...from, ...target.attachment ? this.notesShowing(target.attachment) : await this.notesLinking(key)])];
		// In its place, a mark like the one an update writes: "*Image 2 (excluded from downloads)*".
		const labels = this.settings.labels || DEFAULT_LABELS;
		const failed = labels.downloadFailed.trim();
		// A downloaded file's mark links to the media on X too, found in the post.
		const source = target.attachment ? await this.attachmentSource(target.attachment, from[0]) : undefined;
		const mark = (linkText?: string, linkUrl?: string): string => excludedMark(linkText !== undefined
			? (failed ? linkText.replace(` (${failed})`, "") : linkText).trim() || label
			: target.attachment ? attachmentLabel(target.attachment.basename, labels) : label, this.settings, linkUrl ?? source);
		try {
			for (const note of notes) {
				await this.app.vault.process(note, (content) => {
					const frontmatter = FRONTMATTER.exec(content)?.[0] ?? "";
					return frontmatter + replaceMediaReferences(content.slice(frontmatter.length), path, target.url, mark);
				});
				await this.app.fileManager.processFrontMatter(note, (frontmatter: Record<string, unknown>) => {
					for (const [name, value] of Object.entries(frontmatter)) {
						if (name === EXCLUDED_MEDIA_PROPERTY) continue;
						if (typeof value === "string" && namesMedia(value, path, target.url)) delete frontmatter[name];
						else if (Array.isArray(value)) {
							const kept = value.filter((item) => !(typeof item === "string" && namesMedia(item, path, target.url)));
							if (kept.length === value.length) continue;
							if (kept.length) frontmatter[name] = kept;
							else delete frontmatter[name];
						}
					}
					const excluded = readExcluded(frontmatter);
					if (!excluded.map(excludedKey).includes(key)) excluded.push(key);
					frontmatter[EXCLUDED_MEDIA_PROPERTY] = excluded;
				});
			}
		} catch (error) {
			new Notice(`Could not remove the media: ${errorMessage(error)}`);
			return;
		}
		const file = target.attachment;
		if (file && this.app.vault.getAbstractFileByPath(file.path) === file) {
			try { await this.app.fileManager.trashFile(file); } catch { /* The notes no longer show it: a leftover file is harmless. */ }
		}
		new Notice(`${label} removed${notes.length > 1 ? ` from ${notes.length} notes` : ""}. It won't be downloaded again${notes.length > 1 ? " for these posts" : " for this post"}.`);
	}

	// The URL on X of a downloaded image or video ("post_<id>_image_2"), from its
	// post fetched again. Unknown if the post can't be fetched.
	private async attachmentSource(file: TFile, note: TFile | undefined): Promise<string | undefined> {
		const match = /^post_(\d+)_(image|video)_(\d+)$/.exec(file.basename);
		if (!match) return undefined;
		const screenName = note ? parsePostUrl(this.postUrl(note) ?? "")?.screenName ?? "" : "";
		try {
			const post = await this.fetchPost({ screenName, statusId: match[1] }, (apiUrl) => requestUrl({ url: apiUrl, method: "GET", throw: false }));
			return post.media.find((item) => item.kind === match[2] && String(item.index) === match[3])?.sourceUrl;
		} catch { return undefined; }
	}

	private excludedMedia(file: TFile): string[] {
		return readExcluded(record(this.app.metadataCache.getFileCache(file)?.frontmatter));
	}

	private noteTags(file: TFile): string[] {
		const tags: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.tags;
		const list = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(/[\s,]+/) : [];
		return normalizeTags(list.filter((tag): tag is string => typeof tag === "string"));
	}

	// Files the note links to that X Clipper downloaded for this post
	// ("attachments/post_<id>_…" in the posts folder).
	private async noteAttachments(file: TFile, postIds: string[], postsFolder: string): Promise<TFile[]> {
		const prefixes = postIds.map((id) => `${postsFolder ? `${postsFolder}/` : ""}attachments/post_${id}_`);
		const content = await this.app.vault.cachedRead(file);
		const files = [...content.matchAll(/\[\[([^\]|#^\n]+)/g)]
			.map((match) => this.app.metadataCache.getFirstLinkpathDest(match[1].trim(), file.path))
			.filter((item): item is TFile => item instanceof TFile && prefixes.some((prefix) => item.path.startsWith(prefix)));
		return [...new Set(files)];
	}

	// After an update, trashes the note's previous attachments that it and other
	// notes no longer use.
	private async trashUnused(previous: TFile[], note: TFile, content: string): Promise<void> {
		for (const file of previous) {
			if (content.includes(`[[${file.path}`)) continue;
			const used = Object.entries(this.app.metadataCache.resolvedLinks || {}).some(([source, targets]) => source !== note.path && Object.prototype.hasOwnProperty.call(targets, file.path));
			if (used || this.app.vault.getAbstractFileByPath(file.path) !== file) continue;
			try { await this.app.fileManager.trashFile(file); } catch { /* An unused leftover file is harmless. */ }
		}
	}

	// The cover of an already saved note: its "cover" property, or else its first
	// embedded image (the quote card's avatar is a remote image, not an embed).
	private async existingCover(file: TFile): Promise<string | undefined> {
		const property: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.cover;
		if (typeof property === "string" && property.trim()) return property;
		try {
			const content = await this.app.vault.cachedRead(file);
			for (const match of content.matchAll(/!\[\[([^\]|#^\n]+)/g)) {
				const target = this.app.metadataCache.getFirstLinkpathDest(match[1].trim(), file.path);
				if (target && /^(?:jpe?g|png|gif|webp|avif)$/i.test(target.extension)) return `[[${target.path}]]`;
			}
		} catch { /* Without a readable note, the quoted image URL is used. */ }
		return undefined;
	}

	// Prepares the note's cover when it is an image outside the post's media (a
	// video thumbnail or a link preview): finds the link preview's image on the
	// linked page when X gave none, then downloads the image with the images. On
	// failure, the cover uses its URL.
	// `keep` (an update that does not download covers again) reuses the cover file
	// the note already has, without reading linked pages.
	// `keep`: reuse the cover's still image the note has (`missing`: download it when it has none).
	private async prepareCover(data: NoteData, settings: XClipperSettings, ensure: (path: string) => Promise<void>, options: DownloadOptions, createdFiles: TFile[], keep = false, missing = false): Promise<void> {
		// Only looked up when the cover would show it (as a file or a URL).
		const shown = settings.downloadImages || settings.skippedMediaMode !== "omit";
		if (!keep && shown && !data.post.linkPreview?.imageUrl && coverWantsLinkPreview(data, settings)) {
			const linkPreview = await fetchLinkPreview(data.post, (url) => requestUrl({ url, method: "GET", throw: false, headers: { Accept: "text/html,application/xhtml+xml" } }));
			if (linkPreview) data.post = { ...data.post, linkPreview };
		}
		data.coverPath = await this.downloadCoverStill(data, settings, ensure, options, createdFiles, keep, missing);
	}
	private async downloadCoverStill(data: NoteData, settings: XClipperSettings, ensure: (path: string) => Promise<void>, options: DownloadOptions, createdFiles: TFile[], keep: boolean, missing: boolean): Promise<string | undefined> {
		const source = coverSource(data, settings);
		if (!settings.downloadImages || source?.from !== "still") return undefined;
		if (stillExcluded(data.excludedMedia ?? [], data.post.id, source.name, source.url)) return undefined;
		const folder = attachmentsFolder(settings);
		const kept = keep ? existingFile(`${folder}/post_${data.post.id}_${source.name}`, options.replaceable) : undefined;
		if (kept || (keep && !missing)) return kept;
		try { return (await downloadStill(source.url, `${folder}/post_${data.post.id}_${source.name}`, this.app.vault, () => ensure(folder), options, createdFiles)).path; }
		catch (error) { data.coverError = errorMessage(error); return undefined; }
	}

	// Saves the quoted post like a clip, with its media in "quoted/attachments".
	// Its own quote (if any) stays an inline card, so this never recurses.
	// `target` is its note when it is updated, like a clip: rewritten and renamed
	// in place, its attachments overwritten and its tags kept.
	private async saveQuotedNote(post: PostData, settings: XClipperSettings, compiled: CompiledTemplates, folders: TFolder[], observe?: ObserveVideo, target?: TFile, media?: UpdateMedia): Promise<{ file: TFile; createdFiles: TFile[]; cover?: string }> {
		const quotedSettings: XClipperSettings = { ...settings, postsFolder: quotedFolder(settings.postsFolder) };
		await this.ensureFolderExists(quotedSettings.postsFolder, folders);
		const previous = target ? await this.noteAttachments(target, [post.id], quotedSettings.postsFolder) : [];
		const replaceable = new Set(previous.map((file) => file.path));
		const excludedMedia = target ? this.excludedMedia(target) : [];
		post = withoutExcluded(post, [], excludedMedia).post;
		const batch = await downloadMedia(post, quotedSettings, this.app.vault, (path) => this.ensureFolderExists(path, folders), { observe, replaceable, keep: keptMedia(media), trash: this.trash });
		try {
			const savedAt = new Date();
			const data: NoteData = { post, media: batch.items, manualTags: target ? this.noteTags(target) : [], autoTags: postTags(post.text, settings), savedAt, excludedMedia };
			await this.prepareCover(data, quotedSettings, (path) => this.ensureFolderExists(path, folders), { replaceable }, batch.createdFiles, keptCover(media), media?.missing);
			const content = renderNote(data, quotedSettings, compiled);
			let file: TFile;
			if (target) {
				await this.app.vault.modify(target, content);
				file = target;
				await this.renameNote(target, renderFileName(post, savedAt, quotedSettings, compiled));
				await this.trashUnused(previous, target, content);
			} else file = await this.savePostAsNote(renderFileName(post, savedAt, quotedSettings, compiled), quotedSettings.postsFolder, content);
			return { file, createdFiles: [...(target ? [] : [file]), ...batch.createdFiles], cover: noteCover(data, settings) ?? undefined };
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

	// Clips several links: every post is fetched first, then one t.co prompt covers
	// them all, then the notes are saved. A single link behaves like clipPost; with
	// several, routine notices are replaced by one summary and the failed links are returned.
	// `translationFirst`: the clip dialog's choice; the setting otherwise.
	async clipPosts(links: string[], shouldOpen: boolean, tags: string, progress?: ClipProgress, thread = false, translationFirst?: boolean): Promise<string[]> { return this.withNoteIndex(() => this.clipPostsNow(links, shouldOpen, tags, progress, thread, translationFirst)); }
	private async clipPostsNow(links: string[], shouldOpen: boolean, tags: string, progress?: ClipProgress, thread = false, translationFirst?: boolean): Promise<string[]> {
		if (links.length === 1) { await this.clipPost(links[0], shouldOpen, tags, thread, progress, translationFirst); return []; }
		const started = Date.now();
		let urls = links.map(withScheme);
		// Posts saved before are found by their links at once: one answer for all of
		// them, before anything is fetched.
		const known = await this.savedNotesOf(urls);
		const skipped: TFile[] = [];
		if (known.size && !await this.askToUpdateExisting([...known.values()], true)) {
			skipped.push(...known.values());
			for (const [url, note] of known) await this.mergeQuotedCopy(url, note);
			urls = urls.filter((url) => !known.has(url));
		}
		const confirmed = new Set(known.values());
		const templates = translationFirst === undefined ? undefined : this.clipSettings({ translationFirst });
		const report = progress ?? downloadNotices();
		parseManualTags(tags);
		new Notice(`Clipping ${urls.length} posts...`);
		const run: BatchState = { expanded: 0, shortLinks: 0 };
		const files: TFile[] = [];
		const failed: { url: string; error: string }[] = [];
		const clips: PreparedClip[] = [];
		let existing = 0;
		let updated = 0;
		let duplicates = 0;
		const tracked = new Map<string, Started | undefined>();
		for (const url of urls) tracked.set(url, await this.startNote(url, tags, { thread, translationFirst }));
		try {
			for (const [index, url] of urls.entries()) {
				report({ type: "fetch", index: index + 1, count: urls.length });
				try { clips.push(await this.prepareClip(url, tags, run, thread, templates, tracked.get(url))); }
				catch (error) {
					// Another link of the batch already brought in this post's thread.
					if (error instanceof InProgressError && clips.some((clip) => clip.post.id === error.postId)) { duplicates++; await this.endNote(tracked.get(url), { drop: true }); continue; }
					failed.push({ url, error: errorMessage(error) });
					await this.endNote(tracked.get(url), { error });
				}
			}
			// One answer for every already saved post of the batch.
			const saved = clips.filter((clip) => clip.existing && !confirmed.has(clip.existing));
			if (saved.length && !await this.askToUpdateExisting(saved.flatMap((clip) => clip.existing ? [clip.existing] : []), true)) {
				for (const clip of saved) {
					if (clip.existing) files.push(clip.existing);
					existing++;
					this.inProgress.delete(clip.post.id);
					await this.endNote(tracked.get(clip.url), { drop: true });
				}
				clips.splice(0, clips.length, ...clips.filter((clip) => !clip.existing));
			}
			await this.maybeExpandShortLinks(clips, run);
			for (const [index, clip] of clips.entries()) {
				report({ type: "save", index: index + 1, count: clips.length });
				try {
					const file = await this.saveClip(clip, report, run);
					files.push(file);
					if (clip.existing) updated++;
					await this.endNote(tracked.get(clip.url), {});
				} catch (error) {
					failed.push({ url: clip.url, error: errorMessage(error) });
					await this.endNote(tracked.get(clip.url), { error });
				}
			}
		} finally {
			for (const clip of clips) this.inProgress.delete(clip.post.id);
			// Stopped by an unexpected error: what is left stays pending.
			for (const started of tracked.values()) if (started) this.active.delete(started.id);
		}
		files.push(...skipped);
		existing += skipped.length;
		const parts = [`Saved ${files.length - existing - updated} of ${links.length - duplicates} posts.`];
		if (duplicates) parts.push(`${duplicates} ${duplicates === 1 ? "link was" : "links were"} part of a thread already in the batch.`);
		if (updated) parts.push(`${updated} updated.`);
		if (existing) parts.push(`${existing} already saved, skipped.`);
		if (run.shortLinks) parts.push(`Expanded ${run.expanded} of ${run.shortLinks} t.co ${run.shortLinks === 1 ? "link" : "links"}.`);
		if (failed.length) parts.push(`${failed.length} failed: ${failed.map((item) => `${item.url} (${item.error})`).join("; ")}`);
		new Notice(parts.join(" "), failed.length ? 0 : undefined);
		await this.afterSave(files, { ...this.settings, postsFolder: normalizeFolder(this.settings.postsFolder) }, shouldOpen, started);
		const order = new Map(links.map(withScheme).map((url, index) => [url, index]));
		return failed.map((item) => item.url).sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
	}

	async clipPost(link: string, shouldOpen: boolean, tags: string, thread = false, progress?: ClipProgress, translationFirst?: boolean): Promise<void> { return this.withNoteIndex(() => this.clipPostNow(link, shouldOpen, tags, thread, progress, translationFirst)); }
	private async clipPostNow(link: string, shouldOpen: boolean, tags: string, thread = false, progress?: ClipProgress, translationFirst?: boolean): Promise<void> {
		const started = Date.now();
		const url = withScheme(link);
		// A post saved before is found by its link at once, before anything is fetched.
		const known = (await this.savedNotesOf([url])).get(url);
		if (known && !await this.askToUpdateExisting([known])) {
			await this.mergeQuotedCopy(url, known);
			new Notice("This post is already saved. The existing note was kept unchanged.");
			await this.afterSave([known], { ...this.settings, postsFolder: normalizeFolder(this.settings.postsFolder) }, shouldOpen, started);
			return;
		}
		const report = progress ?? downloadNotices();
		report({ type: "fetch", index: 1, count: 1 });
		const note = await this.startNote(url, tags, { thread, translationFirst });
		let result: PreparedClip;
		try { result = await this.prepareClip(url, tags, undefined, thread, translationFirst === undefined ? undefined : this.clipSettings({ translationFirst }), note); }
		catch (error) { await this.endNote(note, { error }); throw error; }
		try {
			// Found only once fetched (e.g. a later post of a saved thread).
			if (result.existing && result.existing !== known && !await this.askToUpdateExisting([result.existing])) {
				await this.endNote(note, { drop: true });
				new Notice("This post is already saved. The existing note was kept unchanged.");
				await this.afterSave([result.existing], result.settings, shouldOpen, started);
				return;
			}
			await this.maybeExpandShortLinks([result]);
			report({ type: "save", index: 1, count: 1 });
			let file: TFile;
			try { file = await this.saveClip(result, report); }
			catch (error) { await this.endNote(note, { error }); throw error; }
			await this.endNote(note, {});
			await this.afterSave([file], result.settings, shouldOpen, started);
		} finally {
			this.inProgress.delete(result.post.id);
			if (note) this.active.delete(note.id);
		}
	}

	// Creates a clip's note as soon as it starts, with its link and tags, marked
	// pending: it shows in the vault at once, is filled in as the clip goes (see
	// saveClip), and is finished later if Obsidian closes before the clip ends
	// (see resumePending). A pending note of the same post left from before is
	// used again. None for a post being clipped already, or already saved.
	// `choices` that differ from the settings are written in its pending_options.
	// A saved post that also has an older copy in "quoted": the copy is merged into it.
	private async mergeQuotedCopy(url: string, note: TFile): Promise<void> {
		const id = parsePostUrl(url)?.statusId;
		const settings = { ...this.settings, postsFolder: normalizeFolder(this.settings.postsFolder) };
		const quotedCopy = id ? await this.findExisting(id, quotedFolder(settings.postsFolder)) : undefined;
		if (!quotedCopy) return;
		new Notice("This post was also saved as a quoted post; its quoted copy is replaced by the clipped note.");
		await this.upgradeQuotedNote(quotedCopy, note, settings);
	}

	// The saved notes (not pending) of the posts these links point to, by link.
	private async savedNotesOf(urls: string[]): Promise<Map<string, TFile>> {
		const found = new Map<string, TFile>();
		const folder = normalizeFolder(this.settings.postsFolder);
		for (const url of urls) {
			const id = parsePostUrl(url)?.statusId;
			if (!id || this.active.has(id) || this.inProgress.has(id)) continue;
			const note = await this.findExisting(id, folder);
			if (note && !this.isPendingNote(note)) found.set(url, note);
		}
		return found;
	}

	private async startNote(url: string, tags: string, choices: ClipOptions): Promise<Started | undefined> {
		const reference = parsePostUrl(url);
		if (!reference || this.active.has(reference.statusId) || this.inProgress.has(reference.statusId)) return undefined;
		const folder = normalizeFolder(this.settings.postsFolder);
		const existing = await this.findExisting(reference.statusId, folder);
		if (existing && !this.isPendingNote(existing)) return undefined;
		this.active.add(reference.statusId);
		const options = pendingOptions(this.settings.translatePosts ? choices : { thread: choices.thread }, { thread: this.settings.clipThreads, translationFirst: this.settings.translationFirst });
		if (existing) return { id: reference.statusId, note: existing, kept: true, folders: [], options };
		const folders: TFolder[] = [];
		try {
			await this.ensureFolderExists(folder, folders);
			const manual = parseManualTags(tags);
			const properties = { post_url: url, ...(manual.length ? { tags: manual } : {}), [PENDING_PROPERTY]: true, ...(options.length ? { [PENDING_OPTIONS_PROPERTY]: options } : {}) };
			const note = await this.savePostAsNote(`Pending post (${reference.statusId}).md`, folder, `---\n${stringifyYaml(properties)}---\n\nSaving [this post](${url})…\n`);
			return { id: reference.statusId, note, kept: false, folders, options };
		} catch {
			// Without its pending note, the clip still goes on.
			await this.cleanup([], folders);
			this.active.delete(reference.statusId);
			return undefined;
		}
	}

	private isPendingNote(file: TFile): boolean {
		return isTrue(record(this.app.metadataCache.getFileCache(file)?.frontmatter), PENDING_PROPERTY);
	}

	// Once a clip has ended, for its pending note. Saved: saveClip wrote it, still
	// pending only if some media is left to download. Not wanted (the post was
	// saved already, or came with another link of the batch), or failed for good
	// before being saved: the note it just created is deleted. Stopped by a
	// passing problem (no connection, Obsidian in the background...): it stays
	// pending, with the reason in its errors property.
	private async endNote(started: Started | undefined, outcome: { error?: unknown; drop?: boolean }): Promise<void> {
		if (!started) return;
		this.active.delete(started.id);
		const { note } = started;
		if (this.app.vault.getAbstractFileByPath(note.path) !== note || (!outcome.drop && outcome.error === undefined)) return;
		if (outcome.drop || (!started.kept && !isTemporaryError(outcome.error))) {
			try { await this.app.fileManager.trashFile(note); } catch { /* Left pending: finished or dropped later. */ }
			await this.cleanup([], started.folders);
			return;
		}
		await this.recordUpdateError(note, capitalize(plainReason(outcome.error)), isPostNotFound(outcome.error), "Saving");
	}

	// Finishes the pending notes: clips cut short by Obsidian closing (when it
	// starts), or stopped by a passing problem (when it is back in the foreground).
	// Quietly, without opening anything; a notice says when they are done. Each
	// note is tried again at most PENDING_ATTEMPTS times until Obsidian restarts.
	async resumePending(): Promise<void> { return this.withNoteIndex(() => this.resumePendingNow()); }
	private async resumePendingNow(): Promise<void> {
		if (this.resumingPending || this.updatingSavedPosts) return;
		this.resumingPending = true;
		const failed: string[] = [];
		let waiting: SavedNote[] = [];
		try {
			const busy = (url: string): boolean => { const id = parsePostUrl(url)?.statusId; return !id || this.active.has(id) || this.inProgress.has(id); };
			waiting = (await this.savedNotes(normalizeFolder(this.settings.postsFolder), false))
				.filter((note) => isPending(note.facts) && !busy(note.url) && (this.resumeAttempts.get(note.file.path) ?? 0) < PENDING_ATTEMPTS);
			for (const note of waiting) {
				try { await this.resumeNote(note); }
				catch (error) { failed.push(capitalize(plainReason(error))); }
			}
		} finally {
			this.resumingPending = false;
		}
		if (!waiting.length) return;
		const what = waiting.length === 1 ? "pending post" : "pending posts";
		const reasons = [...new Set(failed)].join("; ");
		new Notice(`Finished ${waiting.length - failed.length} of ${waiting.length} ${what}.${failed.length ? ` ${failed.length} still pending: ${reasons}.` : ""}`);
	}

	// A pending note, again: the post is fetched, and the note filled in with
	// only the media it still lacks. Its tags are kept.
	private async resumeNote(note: SavedNote): Promise<void> {
		const id = parsePostUrl(note.url)?.statusId;
		if (!id || this.active.has(id)) return;
		this.active.add(id);
		this.resumeAttempts.set(note.file.path, (this.resumeAttempts.get(note.file.path) ?? 0) + 1);
		const { started: pending, thread, templates } = this.pendingChoices(note);
		const started: Started = { ...pending, id };
		// No question asked: leftover t.co links stay as they are unless always expanded.
		const run: BatchState = { expanded: 0, shortLinks: 0, updating: true, media: { images: true, videos: true, covers: true, missing: true }, ...(this.settings.expandShortLinks === "ask" ? { expand: false } : {}) };
		try {
			const clip = await this.prepareClip(note.url, "", run, thread, templates, started);
			try {
				await this.maybeExpandShortLinks([clip], run);
				await this.saveClip(clip, () => undefined, run);
			} finally {
				this.inProgress.delete(clip.post.id);
			}
			await this.endNote(started, {});
		} catch (error) {
			await this.endNote(started, { error });
			throw error;
		}
	}

	// Shows the caution, filters and media choice; resolves with them, or null.
	askToUpdateSavedPosts(notes: SavedNote[]): Promise<UpdateChoice<SavedNote> | null> {
		const { downloadImages, downloadVideos, skippedMediaMode } = this.settings;
		// Covers are downloaded with images; without them, a cover still shows as a URL (unless omitted).
		const downloads: UpdateMedia = { images: downloadImages, videos: downloadVideos, covers: downloadImages || skippedMediaMode !== "omit" };
		return new Promise((resolve) => new UpdateSavedPostsModal(this.app, notes, downloads, resolve).open());
	}

	// The notes of saved posts directly in `folder`, by path: each one's post link
	// (its post_url property, else the post ID at the end of its file name) and
	// whether it holds a thread.
	private async savedNotes(folder: string, quoted: boolean): Promise<SavedNote[]> {
		const notes: SavedNote[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (file.parent?.path !== (folder || "/")) continue;
			const frontmatter = record(this.app.metadataCache.getFileCache(file)?.frontmatter);
			const property = typeof frontmatter.post_url === "string" && parsePostUrl(frontmatter.post_url) ? frontmatter.post_url : undefined;
			const id = file.name.match(/\((\d+)\)(?: \d+)?\.md$/)?.[1];
			const url = property ?? (id ? `https://x.com/i/status/${id}` : undefined);
			if (!url) continue;
			// Only the notes chosen for an update are read to tell (see withThreads).
			const thread = Number(frontmatter.thread_count) > 1;
			const handle = typeof frontmatter.author_handle === "string" && frontmatter.author_handle.trim() ? frontmatter.author_handle.trim() : parsePostUrl(url)?.screenName || undefined;
			const facts: NoteFacts = { quoted, saved: propertyTime(frontmatter.date_saved) ?? file.stat?.ctime, posted: propertyTime(frontmatter.date_posted), tags: this.noteTags(file), author: handle, properties: frontmatter };
			notes.push({ file, label: file.basename, url, thread, facts });
		}
		return notes.sort((a, b) => a.file.path.localeCompare(b.file.path));
	}

	// Whether each note holds a thread, also for templates without [thread_count]
	// (from the separator between its posts).
	private async withThreads(notes: SavedNote[]): Promise<SavedNote[]> {
		const result: SavedNote[] = [];
		for (const note of notes) result.push(note.thread ? note : { ...note, thread: (await this.app.vault.cachedRead(note.file)).includes(THREAD_SEPARATOR) });
		return result;
	}

	// "Update saved posts": fetches the saved posts chosen in its dialog (filters)
	// again and rewrites their notes, one after the other, behind a progress
	// dialog with a Stop button. Quoted
	// posts' notes go first, so the notes quoting them get their new covers. A
	// note whose post cannot be fetched is left unchanged.
	async updateSavedPosts(): Promise<void> {
		if (this.updatingSavedPosts) { new Notice("The saved posts are already being updated."); return; }
		const folder = normalizeFolder(this.settings.postsFolder);
		const saved = [...await this.savedNotes(quotedFolder(folder), true), ...await this.savedNotes(folder, false)];
		if (!saved.length) { new Notice(`No saved posts found in ${folder ? `“${folder}”` : "the vault root"}.`); return; }
		const choice = await this.askToUpdateSavedPosts(saved);
		if (choice?.notes.length) await this.runSavedPostsUpdate(choice.notes, choice.media);
	}

	// Updates `notes`, then says how it went. Failures are grouped by reason, and
	// a Retry button updates the notes that failed again.
	// "Retry failed downloads": updates the saved notes whose errors property lists
	// a failed download, keeping the files they have and downloading the missing
	// ones (e.g. after switching apps while clipping on mobile).
	async retryFailedDownloads(): Promise<void> {
		if (this.updatingSavedPosts) { new Notice("The saved posts are already being updated."); return; }
		const folder = normalizeFolder(this.settings.postsFolder);
		const saved = [...await this.savedNotes(quotedFolder(folder), true), ...await this.savedNotes(folder, false)];
		const failed = saved.filter((note) => failedDownloads(note.facts));
		if (!failed.length) { new Notice("No saved post has failed downloads."); return; }
		await this.runSavedPostsUpdate(failed, { images: true, videos: true, covers: true, missing: true });
	}

	private async runSavedPostsUpdate(notes: SavedNote[], media: UpdateMedia | undefined): Promise<void> { return this.withNoteIndex(() => this.runSavedPostsUpdateNow(notes, media)); }
	private async runSavedPostsUpdateNow(chosen: SavedNote[], media: UpdateMedia | undefined): Promise<void> {
		if (this.updatingSavedPosts || !chosen.length) return;
		const notes = await this.withThreads(chosen);
		this.updatingSavedPosts = true;
		let stopped = false;
		const panel = new ClipProgressPanel(() => { stopped = true; });
		const progress = new ClipProgressModal(this.app, panel, notes.length, media?.missing
			? `Downloading the missing media of ${notes.length} ${notes.length === 1 ? "note" : "notes"}`
			: `Updating ${notes.length} saved ${notes.length === 1 ? "post" : "posts"}`);
		progress.open();
		const run: BatchState = { expanded: 0, shortLinks: 0, updating: true, media };
		const failed: { note: SavedNote; error: string }[] = [];
		let done = 0;
		const ahead = this.fetchAhead(notes, () => stopped || done >= notes.length, () => done);
		try {
			const templates = this.clipSettings();
			for (const [index, note] of notes.entries()) {
				if (stopped) break;
				panel.report({ type: "update", index: index + 1, count: notes.length });
				done++;
				ahead.moved();
				try {
					// A note deleted while the update runs is skipped.
					if (this.app.vault.getAbstractFileByPath(note.file.path) !== note.file) throw new Error("The note was deleted");
					if (note.facts.quoted) await this.updateQuotedNote(note, templates, run, panel.report);
					else await this.updateClippedNote(note, templates, run, panel.report);
				} catch (error) {
					const reason = capitalize(plainReason(error));
					failed.push({ note, error: reason });
					await this.recordUpdateError(note.file, reason, isPostNotFound(error));
				}
			}
		} finally {
			this.updatingSavedPosts = false;
			this.fetched = undefined;
			ahead.moved();
			progress.end();
		}
		const parts = [`Updated ${done - failed.length} of ${notes.length} saved ${notes.length === 1 ? "post" : "posts"}.`];
		if (stopped && done < notes.length) parts.push(`Stopped: ${notes.length - done} not updated.`);
		if (run.shortLinks) parts.push(`Expanded ${run.expanded} of ${run.shortLinks} t.co ${run.shortLinks === 1 ? "link" : "links"}.`);
		if (failed.length) parts.push(`${failed.length} left unchanged:`);
		const notice = new Notice(parts.join(" "), failed.length ? 0 : undefined);
		if (!failed.length) return;
		const reasons = new Map<string, string[]>();
		for (const { note, error } of failed) reasons.set(error, [...reasons.get(error) ?? [], note.file.basename]);
		const list = notice.messageEl.createEl("ul", { cls: "x-clipper-update-failures" });
		for (const [reason, names] of reasons) {
			const shown = names.slice(0, 5).map((name) => `“${name}”`);
			if (names.length > 5) shown.push(`${names.length - 5} more`);
			list.createEl("li", { text: `${reason}: ${shown.join(", ")}` });
		}
		const retry = notice.messageEl.createEl("button", { cls: "mod-cta x-clipper-update-retry", text: `Retry ${failed.length} ${failed.length === 1 ? "note" : "notes"}` });
		retry.addEventListener("click", (event) => {
			event.stopPropagation();
			notice.hide();
			void this.runSavedPostsUpdate(failed.map((item) => item.note), media);
		});
	}

	// Fetches what the next notes need from X while the current one is saved:
	// FETCH_WORKERS posts at a time, at most FETCH_AHEAD notes ahead of the one
	// being saved (`saving()`), until `over()`. Media and notes are still saved
	// one after the other. Call `moved()` when the saved note changes.
	private fetchAhead(notes: SavedNote[], over: () => boolean, saving: () => number): { moved: () => void } {
		this.fetched = { posts: new Map(), threads: new Map() };
		let next = 0;
		let waiting: Array<() => void> = [];
		const moved = (): void => { const wake = waiting; waiting = []; wake.forEach((resume) => resume()); };
		const worker = async (): Promise<void> => {
			while (!over() && next < notes.length) {
				if (next >= saving() + FETCH_AHEAD) { await new Promise<void>((resume) => waiting.push(resume)); continue; }
				const note = notes[next++];
				// A failure is met again, and reported, when the note is saved.
				try { await this.prefetchNote(note); } catch { /* See above. */ }
			}
		};
		for (let count = 0; count < FETCH_WORKERS; count++) void worker();
		return { moved };
	}

	// A failed update leaves the note unchanged but for its errors property, which
	// says when and why (replacing an earlier update's error), e.g. "Update on
	// 2026-12-06 failed: post not found on X (deleted, private or wrong link)".
	// The next successful update rewrites the note, and with it the property.
	// `gone`: X no longer has the post, so the note also gets post_unavailable,
	// which leaves it out of the next updates by default.
	// `what` failed ("Update", or "Saving" for a pending note): one line in the
	// errors property, replacing an earlier one of the same kind. A post gone
	// from X is marked unavailable, and is no longer pending.
	private async recordUpdateError(file: TFile, reason: string, gone: boolean, what = "Update"): Promise<void> {
		if (this.app.vault.getAbstractFileByPath(file.path) !== file) return;
		const entry = `${what} on ${moment().format("YYYY-MM-DD")} failed: ${/^X\b/.test(reason) ? reason : `${reason.charAt(0).toLowerCase()}${reason.slice(1)}`}`;
		try {
			await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				const current: unknown = frontmatter[ERRORS_PROPERTY];
				const kept = (Array.isArray(current) ? current : typeof current === "string" ? [current] : [])
					.filter((item): item is string => typeof item === "string" && !item.startsWith(`${what} on `));
				frontmatter[ERRORS_PROPERTY] = [...kept, entry];
				if (gone) {
					frontmatter[UNAVAILABLE_PROPERTY] = true;
					delete frontmatter[PENDING_PROPERTY];
					delete frontmatter[PENDING_OPTIONS_PROPERTY];
				}
			});
		} catch { /* The final notice still lists the failure. */ }
	}

	// A pending note's choices: those in its pending_options, else the settings'
	// (the thread too when the note has one already).
	private pendingChoices(note: SavedNote, templates?: Templates): { started: Started; thread: boolean; templates?: Templates } {
		const choices = readPendingOptions(note.facts.properties);
		const options = pendingOptions(choices, {});
		return {
			started: { id: parsePostUrl(note.url)?.statusId ?? "", note: note.file, kept: true, folders: [], options },
			thread: choices.thread ?? (note.thread || this.settings.clipThreads),
			templates: choices.translationFirst === undefined ? templates : this.clipSettings({ translationFirst: choices.translationFirst }),
		};
	}

	private async updateClippedNote(note: SavedNote, templates: Templates, run: BatchState, report: ClipProgress): Promise<void> {
		// A pending note is filled in (or, when the post has another note, removed).
		const own = isPending(note.facts) ? this.pendingChoices(note, templates) : undefined;
		const clip = own
			? await this.prepareClip(note.url, "", run, own.thread, own.templates, own.started)
			: await this.prepareClip(note.url, "", run, note.thread, templates);
		try {
			// Two notes of the same post: only the first one found is updated.
			if (!own && clip.existing !== note.file) throw new Error(clip.existing ? `“${clip.existing.basename}” is the note of the same post` : "The note of this post was not found");
			await this.maybeExpandShortLinks([clip], run);
			await this.saveClip(clip, report, run);
		} finally {
			this.inProgress.delete(clip.post.id);
		}
	}

	private async updateQuotedNote(note: SavedNote, templates: Templates, run: BatchState, report: ClipProgress): Promise<void> {
		const reference = parsePostUrl(note.url);
		if (!reference) throw new Error(postUrlError(note.url));
		if (this.inProgress.has(reference.statusId)) throw new InProgressError(reference.statusId);
		this.inProgress.add(reference.statusId);
		try {
			let post = await this.fetchPost(reference, (apiUrl) => requestUrl({ url: apiUrl, method: "GET", throw: false }));
			await this.expandShortLinksIn([{ clip: 0, post, set: (next) => { post = next; } }], run);
			await this.saveQuotedNote(post, templates.settings, templates.compiled, [], this.observeVideos(report), note.file, run.media);
			(run.refreshed ??= new Set()).add(reference.statusId);
		} finally {
			this.inProgress.delete(reference.statusId);
		}
	}

	// The author's thread around `requested`, oldest first. A post outside a thread
	// (or a thread that cannot be listed) is clipped on its own.
	// `issue`: why the thread could not be listed.
	private async fetchThread(requested: PostData, reference: PostReference, request: PostRequest): Promise<{ posts: PostData[]; issue?: string }> {
		let ids: string[];
		try { ids = await this.fetchThreadList({ ...reference, statusId: requested.id }, request); }
		catch (error) {
			new Notice(`Could not get the thread; this post is saved on its own. ${errorMessage(error)}`);
			return { posts: [requested], issue: noteError("Thread not loaded, only this post saved", error) };
		}
		if (ids.length < 2) return { posts: [requested] };
		const posts: PostData[] = [];
		for (const [index, id] of ids.entries()) {
			if (id === requested.id) { posts.push(requested); continue; }
			try { posts.push(await this.fetchPost({ screenName: requested.authorScreenName, statusId: id }, request)); }
			catch (error) { throw new Error(`Thread post ${index + 1} of ${ids.length} not loaded: ${plainReason(error)}`); }
		}
		return { posts };
	}

	// The settings and templates of a clip. An invalid saved template falls back to
	// the default one.
	// A post, with X's translation when translations are on: into the chosen
	// language, else Obsidian's.
	private fetchPost(reference: PostReference, request: PostRequest): Promise<PostData> {
		const cached = this.fetched?.posts.get(reference.statusId);
		if (cached) return cached;
		const language = this.settings.translatePosts ? this.settings.translationLanguage || moment.locale() : undefined;
		const post = fetchPostData(reference, request, undefined, language);
		this.fetched?.posts.set(reference.statusId, post);
		return post;
	}

	// The IDs of the thread around a post (see fetchThreadIds), fetched once per update.
	private fetchThreadList(reference: PostReference, request: PostRequest): Promise<string[]> {
		const cached = this.fetched?.threads.get(reference.statusId);
		if (cached) return cached;
		const ids = fetchThreadIds(reference, request);
		this.fetched?.threads.set(reference.statusId, ids);
		return ids;
	}

	// Fetches ahead what updating `note` will need from X: its post, its thread
	// and its quoted post (unless that one has a note already). Nothing is written.
	private async prefetchNote(note: SavedNote): Promise<void> {
		const reference = parsePostUrl(note.url);
		if (!reference) return;
		const request = (apiUrl: string) => requestUrl({ url: apiUrl, method: "GET", throw: false });
		const post = await this.fetchPost(reference, request);
		if (note.thread) {
			const ids = await this.fetchThreadList({ ...reference, statusId: post.id }, request);
			for (const id of ids) await this.fetchPost({ screenName: post.authorScreenName, statusId: id }, request);
		}
		const quote = post.quoteUrl ? parsePostUrl(post.quoteUrl) : undefined;
		if (!note.facts.quoted && this.settings.saveQuotedPosts && quote && quote.statusId !== post.id) {
			const folder = normalizeFolder(this.settings.postsFolder);
				// A quoted post's note in "quoted" is rewritten too, so its post is fetched as well.
				if (!await this.findExisting(quote.statusId, folder)) await this.fetchPost(quote, request);
		}
	}

	// `choices`: what the clip dialog chose for these clips (e.g. which tab first).
	private clipSettings(choices: Partial<XClipperSettings> = {}): Templates {
		const settings: XClipperSettings = { ...this.settings, ...choices, postsFolder: normalizeFolder(this.settings.postsFolder) };
		try {
			const compiled = compileTemplates(settings);
			renderNote(previewData(settings), settings, compiled);
			return { settings, compiled };
		} catch (error) {
			new Notice(`Invalid saved template; using the default for this clip. ${errorMessage(error)}`);
			const fallback: XClipperSettings = { ...settings, templateMode: "default" };
			return { settings: fallback, compiled: compileTemplates(fallback) };
		}
	}

	// Fetches the post and its quoted post, and finds its note if it was clipped
	// before. The post stays marked in progress until the caller has saved or
	// skipped it.
	// `pending`: the clip's pending note, filled in unless the post has another note.
	private async prepareClip(url: string, tags: string, run?: BatchState, wantThread = false, templates?: Templates, pending?: Started): Promise<PreparedClip> {
		const placeholder = pending?.note;
		const reference = parsePostUrl(url);
		if (!reference) throw new Error(postUrlError(url));
		const manualTags = parseManualTags(tags);
		if (this.inProgress.has(reference.statusId)) throw new InProgressError(reference.statusId);
		this.inProgress.add(reference.statusId);
		let prepared = false;
		try {
			const { settings, compiled } = templates ?? this.clipSettings();
			if (!run) new Notice("Fetching post data...");
			const request = (apiUrl: string) => requestUrl({ url: apiUrl, method: "GET", throw: false });
			const requested = await this.fetchPost(reference, request);
			const { posts, issue: threadIssue } = wantThread ? await this.fetchThread(requested, reference, request) : { posts: [requested], issue: undefined };
			const post = posts[0];
			const later = posts.slice(1);
			if (post.id !== reference.statusId && this.inProgress.has(post.id)) throw new InProgressError(post.id);
			const existing = await this.findExisting(post.id, settings.postsFolder, placeholder);
			if (existing) {
				const quotedCopy = await this.findExisting(post.id, quotedFolder(settings.postsFolder));
				if (quotedCopy) {
					new Notice("This post was also saved as a quoted post; its quoted copy is replaced by the clipped note.");
					await this.upgradeQuotedNote(quotedCopy, existing, settings);
				}
			}
			const quote = await this.findQuotedPost(post, settings);
			// A thread post quoting another post of the same thread keeps it as a card.
			const threadIds = new Set(posts.map((item) => item.id));
			const thread: ThreadPart[] = [];
			for (const item of later) {
				const quoted = item.quoteUrl ? parsePostUrl(item.quoteUrl)?.statusId : undefined;
				thread.push({ post: item, ...(quoted && !threadIds.has(quoted) ? { quote: await this.findQuotedPost(item, settings) } : {}) });
			}
			this.inProgress.delete(reference.statusId);
			this.inProgress.add(post.id);
			prepared = true;
			return { url, post, thread, ...(existing ? { existing } : {}), ...(pending ? { placeholder: pending.note, pendingOptions: pending.options } : {}), quote, manualTags, settings, compiled, issues: threadIssue ? [threadIssue] : [] };
		} finally {
			if (!prepared) this.inProgress.delete(reference.statusId);
		}
	}

	// The note of a quoted post: one saved meanwhile (in a batch, or by an earlier
	// post of the same thread), the one found when fetching, or a new one in
	// "quoted". Without a note, the quote stays a card.
	// `issue`: what went wrong with the quoted post, in plain words.
	// `refresh`: the post quoting it is being updated, so is the quoted post's note.
	private async resolveQuote(quote: QuoteRef | undefined, settings: XClipperSettings, compiled: CompiledTemplates, folders: TFolder[], createdFiles: TFile[], observe?: ObserveVideo, run?: BatchState, refresh = false): Promise<{ note?: TFile; cover?: string; issue?: string }> {
		if (refresh && quote?.copy && quote.existing) return this.refreshQuote(quote.existing, quote.copy, settings, compiled, folders, observe, run);
		if (quote?.issue) return { issue: `quoted post not loaded, kept inside the note: ${quote.issue}` };
		let note = quote?.existing;
		let post = quote?.post;
		if (post) {
			const saved = await this.findExisting(post.id, settings.postsFolder) ?? await this.findExisting(post.id, quotedFolder(settings.postsFolder));
			if (saved) { note = saved; post = undefined; }
		}
		if (post) {
			try {
				const saved = await this.saveQuotedNote(post, settings, compiled, folders, observe);
				createdFiles.push(...saved.createdFiles);
				return { note: saved.file, cover: saved.cover };
			} catch (error) {
				new Notice(`Could not save the quoted post as a note; it is kept inside the note. ${errorMessage(error)}`);
				return { issue: `quoted post not saved as its own note: ${plainReason(error)}` };
			}
		}
		return note ? { note, cover: await this.existingCover(note) } : {};
	}

	// Rewrites the note of a quoted post while updating the post that quotes it
	// (from Update saved posts or the clip dialog), once per update. Its note is
	// kept as it was if the post could not be fetched or saved. A quoted post that
	// was clipped is updated as its own clip.
	private async refreshQuote(note: TFile, reference: PostReference, settings: XClipperSettings, compiled: CompiledTemplates, folders: TFolder[], observe?: ObserveVideo, run?: BatchState): Promise<{ note?: TFile; cover?: string; issue?: string }> {
		if (this.app.vault.getAbstractFileByPath(note.path) !== note) return {};
		const unchanged = async (reason?: string) => ({ note, cover: await this.existingCover(note), ...(reason ? { issue: `quoted post not updated: ${reason}` } : {}) });
		if (run?.refreshed?.has(reference.statusId)) return unchanged();
		try {
			const post = await this.fetchPost(reference, (apiUrl) => requestUrl({ url: apiUrl, method: "GET", throw: false }));
			// Committed on its own: its new files are not undone if this post's note fails.
			const saved = await this.saveQuotedNote(post, settings, compiled, folders, observe, note, run?.media);
			if (run) (run.refreshed ??= new Set()).add(reference.statusId);
			return { note: saved.file, cover: saved.cover };
		} catch (error) {
			return unchanged(plainReason(error));
		}
	}

	// Saves a prepared clip. Vault lookups are repeated here because, in a batch,
	// an earlier post may have saved this post or its quoted post in the meantime.
	// Reports each long video download of a clip, which can be canceled from its progress.
	private observeVideos(progress: ClipProgress): ObserveVideo {
		return (post, item, total) => {
			const controller = new AbortController();
			progress({ type: "download-start", video: item.index, author: post.authorScreenName, total, cancel: () => controller.abort() });
			return {
				signal: controller.signal,
				update: (received) => progress({ type: "download-progress", received }),
				end: () => progress({ type: "download-end" }),
			};
		};
	}

	private async saveClip(clip: PreparedClip, progress: ClipProgress, run?: BatchState): Promise<TFile> {
		const { manualTags, settings, compiled } = clip;
		const observe = this.observeVideos(progress);
		const folders: TFolder[] = [];
		const createdFiles: TFile[] = [];
		let committed = false;
		try {
			const valid = (file?: TFile): TFile | undefined => file && this.app.vault.getAbstractFileByPath(file.path) === file ? file : undefined;
			// The post's note, or else the clip's pending note.
			const target = valid(clip.existing) ?? valid(clip.placeholder);
			// An update (from Update saved posts or the clip dialog) also updates the quoted posts' notes.
			const updating = Boolean(run?.updating || (target && target === clip.existing));
			const quoteRun: BatchState = run ?? { expanded: 0, shortLinks: 0 };
			const quotedCopy = await this.findExisting(clip.post.id, quotedFolder(settings.postsFolder));
			if (quotedCopy) new Notice("This post was saved as a quoted post; it will be upgraded to a full clip.");
			// Updating: the note's own attachments are overwritten in place and its tags kept.
			const previous = target ? await this.noteAttachments(target, [clip.post, ...clip.thread.map((part) => part.post)].map((item) => item.id), settings.postsFolder) : [];
			const keptTags = target ? this.noteTags(target) : [];
			// Media the user removed from the note is left out, as if the post had none.
			const excludedMedia = target ? this.excludedMedia(target) : [];
			const { post, thread: parts } = withoutExcluded(clip.post, clip.thread, excludedMedia);
			this.ensureDateTimeProperties(dateProperties(compiled));
			await this.ensureFolderExists(settings.postsFolder, folders);
			const { note: quoteNote, cover: quoteCover, issue: quoteIssue } = await this.resolveQuote(clip.quote, settings, compiled, folders, createdFiles, observe, quoteRun, updating);
			const issues = [...clip.issues, ...(quoteIssue ? [capitalize(quoteIssue)] : [])];
			const autoTags = normalizeTags([post, ...parts.map((part) => part.post)].flatMap((item) => postTags(item.text, settings)));
			const savedAt = new Date();
			// A pending note gets the post's text at once, before its media, still pending.
			if (target && target === clip.placeholder) {
				const draft: NoteData = { post, media: [], manualTags: normalizeTags([...keptTags, ...manualTags]), autoTags, savedAt, quoteNote: quoteNote?.path, quoteCover, ...(parts.length ? { thread: parts.map((part) => ({ post: part.post, media: [] })) } : {}), pending: { options: clip.pendingOptions ?? [] }, excludedMedia };
				await this.app.vault.modify(target, renderNote(draft, settings, compiled));
			}
			// With its own note, the quoted post's media lives there, not in this post's attachments.
			const ownPost = quoteNote ? { ...post, media: post.media.filter((item) => !item.quoted) } : post;
			const replaceable = new Set(previous.map((file) => file.path));
			const ensure = (path: string) => this.ensureFolderExists(path, folders);
			const keep = keptMedia(run?.media);
			const batch = await downloadMedia(ownPost, settings, this.app.vault, ensure, { replaceable, observe, keep, trash: this.trash });
			createdFiles.push(...batch.createdFiles);
			// Later thread posts get their quoted posts' notes too; a quote without one
			// stays a card, with its media downloaded alongside the post's.
			const thread: ThreadPost[] = [];
			for (const part of parts) {
				const quote = await this.resolveQuote(part.quote, settings, compiled, folders, createdFiles, observe, quoteRun, updating);
				if (quote.issue) issues.push(`Post ${thread.length + 2}, ${quote.issue}`);
				const own = quote.note ? { ...part.post, media: part.post.media.filter((item) => !item.quoted) } : part.post;
				const result = await downloadMedia(own, settings, this.app.vault, ensure, { replaceable, observe, keep, trash: this.trash });
				createdFiles.push(...result.createdFiles);
				thread.push({ post: part.post, media: result.items, ...(quote.note ? { quoteNote: quote.note.path } : {}) });
			}
			const allMedia = [...batch.items, ...thread.flatMap((part) => part.media)];
			const data: NoteData = { post, media: batch.items, manualTags: normalizeTags([...keptTags, ...manualTags]), autoTags, savedAt, quoteNote: quoteNote?.path, quoteCover, ...(thread.length ? { thread } : {}), ...(issues.length ? { issues } : {}), excludedMedia };
			await this.prepareCover(data, settings, ensure, { replaceable }, createdFiles, keptCover(run?.media), run?.media?.missing);
			// Media that a passing problem stopped: the note stays pending, to be finished later.
			clip.incomplete = allMedia.some((item) => item.status === "failed" && isTemporaryError(item.error ?? "")) || (data.coverError !== undefined && isTemporaryError(data.coverError));
			if (clip.incomplete) data.pending = { options: clip.pendingOptions ?? [] };
			const content = renderNote(data, settings, compiled);
			let file: TFile;
			if (target) { await this.app.vault.modify(target, content); file = target; await this.renameNote(target, renderFileName(post, savedAt, settings, compiled)); }
			else file = await this.savePostAsNote(renderFileName(post, savedAt, settings, compiled), settings.postsFolder, content);
			committed = true;
			// The post had another note: the pending one is no longer needed.
			if (clip.placeholder && valid(clip.placeholder) && clip.placeholder !== file) {
				try { await this.app.fileManager.trashFile(clip.placeholder); } catch { /* Left pending: removed by its next try. */ }
			}
			if (target) await this.trashUnused(previous, target, content);
			if (quotedCopy) await this.upgradeQuotedNote(quotedCopy, file, settings);
			const count = (status: "downloaded" | "skipped" | "failed"): number => allMedia.filter((item) => item.status === status).length;
			const what = thread.length ? `Thread of ${thread.length + 1} posts` : "Post";
			// Only the media counts that are not zero, e.g. "Post saved. Media: 2 downloaded."
			const media = (["downloaded", "skipped", "failed"] as const).filter((status) => count(status)).map((status) => `${count(status)} ${status}`);
			if (!run) new Notice(`${what} ${target && target === clip.existing ? "updated" : "saved"}.${media.length ? ` Media: ${media.join(", ")}.` : ""}`);
			const errors = allMedia.filter((item) => item.status === "failed").map((item) => `${item.kind} ${item.index}: ${plainReason(item.error ?? "")}`);
			const later = clip.incomplete ? "The note stays pending: X Clipper will try again when Obsidian is back or next starts" : `Run “Retry failed downloads” to download ${errors.length === 1 ? "it" : "them"} later`;
			if (errors.length) new Notice(`Some media${run ? ` of ${post.url}` : ""} could not be saved: ${errors.join("; ")}. ${later}.`);
			if (!run?.updating) {
				try { await this.recordTagHistory(manualTags, autoTags); }
				catch { new Notice("Note saved, but tag history could not be saved."); }
			}
			return file;
		} finally {
			await this.cleanup(committed ? [] : createdFiles, folders);
		}
	}
}
