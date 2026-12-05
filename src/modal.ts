import { App, Modal, Setting, TextComponent, TextAreaComponent, ButtonComponent, Notice } from "obsidian";
import { normalizeTags, parseManualTags } from "./constants";
import { parsePostUrls } from "./post-source";
import { errorMessage } from "./types";
import { TagSuggest, WordSuggest } from "./tag-suggest";
import { bareHandle, EMPTY_FILTER, matchesFilter, REFETCH_ALL } from "./update-filter";
import type { DateField, NoteFacts, UpdateFilter, UpdateMedia } from "./update-filter";

export type ShortLinkChoice = { expand: boolean; remember: boolean };

// Asks whether already saved posts are updated or skipped. `notes` are the saved
// notes' names; in a batch, one answer covers all of them. Closing the dialog skips.
export class ExistingPostModal extends Modal {
	private update = false;
	constructor(app: App, notes: string[], inBatch: boolean, private resolve: (update: boolean) => void) {
		super(app);
		const many = notes.length > 1;
		this.setTitle(many ? "Posts already saved" : "Post already saved");
		const names = notes.slice(0, 5).map((name) => `“${name}”`);
		if (notes.length > 5) names.push(`and ${notes.length - 5} more`);
		if (!inBatch) this.contentEl.createEl("p", { text: `This post is already saved as ${names[0]}.` });
		else {
			this.contentEl.createEl("p", { text: many ? `${notes.length} posts in this batch are already saved:` : `1 post in this batch is already saved:` });
			const list = this.contentEl.createEl("ul");
			for (const name of names) list.createEl("li", { text: name });
		}
		this.contentEl.createEl("p", { text: `Updating replaces ${many ? "each note's" : "the note's"} content with the post as it is now, including its media, and renames ${many ? "each note" : "it"} to match. Tags and links to ${many ? "the notes" : "it"} are kept; your edits are lost.`, cls: "setting-item-description" });
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText(many ? "Skip all" : "Skip").onClick(() => { this.update = false; this.close(); }))
			.addButton((button) => button.setButtonText(many ? "Update all" : "Update").setCta().onClick(() => { this.update = true; this.close(); }));
	}
	onClose(): void { this.resolve(this.update); }
}

// The authors of saved posts (handles as saved), most saved first.
function savedAuthors(notes: ReadonlyArray<{ facts: NoteFacts }>): string[] {
	const counts = new Map<string, { handle: string; count: number }>();
	for (const { facts } of notes) {
		if (!facts.author) continue;
		const key = bareHandle(facts.author);
		const entry = counts.get(key);
		if (entry) entry.count++; else counts.set(key, { handle: facts.author.replace(/^[@\uff20]/, ""), count: 1 });
	}
	return [...counts.values()].sort((a, b) => b.count - a.count || a.handle.localeCompare(b.handle)).map((entry) => entry.handle);
}

// Chooses which saved posts "Update saved posts" rewrites, and what it downloads
// again. After a caution, two collapsible sections: Posts (filters by date, tag,
// author or property, and quoted posts' notes) and Media (one toggle per kind of
// download the settings enable). Fields show only when they apply. Resolves with
// the matching notes and the media choice, or null when canceled.
export interface UpdateChoice<T> { notes: T[]; media: UpdateMedia }
// `label` is how a note is listed (its title).
export class UpdateSavedPostsModal<T extends { facts: NoteFacts; label: string }> extends Modal {
	private chosen: UpdateChoice<T> | null = null;
	// `downloads`: which kinds of media the settings download (others get no toggle).
	constructor(app: App, folder: string, notes: T[], downloads: UpdateMedia, private readonly resolve: (choice: UpdateChoice<T> | null) => void) {
		super(app);
		this.setTitle("Update saved posts");
		this.modalEl.classList.add("x-clipper-update");
		const caution = this.contentEl.createDiv({ cls: "callout", attr: { "data-callout": "warning" } });
		caution.createDiv({ cls: "callout-title" }).createDiv({ cls: "callout-title-inner", text: "Caution" });
		caution.createDiv({ cls: "callout-content" }).createEl("p", { text: "Each post is fetched again and its note rewritten with the current template. With many notes this takes a long time and makes many requests, which can get limited: choose only the posts you need. You can stop at any time." });

		const filter: UpdateFilter = { ...EMPTY_FILTER, tags: [], authors: [] };
		const media: UpdateMedia = { ...REFETCH_ALL };
		const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
		const where = folder ? `“${folder}”` : "the vault root";
		const section = (title: string, open: boolean): { body: HTMLElement; note: HTMLElement } => {
			const details = this.contentEl.createEl("details", { cls: "x-clipper-update-section" });
			details.open = open;
			const summary = details.createEl("summary");
			summary.createSpan({ text: title });
			return { body: details.createDiv(), note: summary.createSpan({ cls: "x-clipper-update-summary" }) };
		};
		const posts = section("Posts", true);
		const preview = section("Matching notes", true);
		const previewList = preview.body.createEl("ul", { cls: "x-clipper-update-list" });
		const downloadsSection = downloads.images || downloads.videos || downloads.covers ? section("Media", false) : undefined;
		const footer = this.contentEl.createDiv({ cls: "x-clipper-update-footer" });
		const count = footer.createEl("p", { cls: "setting-item-description" });
		let submit: ButtonComponent | undefined;
		let dateMode: "any" | DateField = "any";
		const bounds = { from: "", until: "" };
		const time = (value: string): number | undefined => {
			const parsed = dateMode !== "any" && value ? new Date(value).getTime() : NaN;
			return Number.isNaN(parsed) ? undefined : parsed;
		};
		const matching = (): T[] => notes.filter((note) => matchesFilter(note.facts, filter));
		const rows: { from?: Setting; until?: Setting; value?: TextComponent } = {};
		const refresh = (): void => {
			filter.dateField = dateMode === "any" ? "saved" : dateMode;
			filter.from = time(bounds.from);
			filter.until = time(bounds.until);
			rows.from?.settingEl.toggle(dateMode !== "any");
			rows.until?.settingEl.toggle(dateMode !== "any");
			rows.value?.inputEl.toggle(Boolean(filter.property.trim()));
			const active = [
				filter.from !== undefined || filter.until !== undefined ? `${dateMode} date` : "",
				filter.tags.length ? "tags" : "", filter.authors.length ? "author" : "", filter.property.trim() ? "property" : "",
				filter.includeQuoted ? "" : "no quoted posts",
			].filter(Boolean);
			posts.note.setText(active.length ? `Filtered by ${active.join(", ")}` : `All ${plural(notes.length, "saved post")}`);
			const again = (["images", "videos", "covers"] as const).filter((kind) => downloads[kind]);
			const kept = again.filter((kind) => !media[kind]);
			downloadsSection?.note.setText(!kept.length ? `Downloads ${again.join(", ")} again` : kept.length === again.length ? `Keeps the existing ${kept.join(", ")}` : `Keeps the existing ${kept.join(", ")}; downloads the rest again`);
			const matched = matching();
			const total = matched.length;
			preview.note.setText(total ? plural(total, "note") : "None");
			renderPreview(matched);
			count.setText(`${total} of ${plural(notes.length, "saved post")} in ${where} ${total === 1 ? "matches" : "match"}. Tags and links to the notes are kept; your edits to them are lost.`);
			submit?.setButtonText(total ? `Update ${plural(total, "note")}` : "No notes match").setDisabled(!total);
		};

		// The first notes that match, each with its author, saved date and folder.
		const PREVIEW_LIMIT = 100;
		const dateText = (time: number | undefined): string => time === undefined ? "" : new Date(time).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
		const renderPreview = (matched: T[]): void => {
			previewList.empty();
			if (!matched.length) { previewList.createEl("li", { cls: "x-clipper-update-empty", text: "No saved post matches these filters." }); return; }
			for (const note of matched.slice(0, PREVIEW_LIMIT)) {
				const item = previewList.createEl("li");
				item.createSpan({ cls: "x-clipper-update-name", text: note.label });
				const details = [note.facts.author ? `@${note.facts.author.replace(/^[@\uff20]/, "")}` : "", note.facts.saved !== undefined ? `saved ${dateText(note.facts.saved)}` : "", note.facts.quoted ? "quoted" : ""].filter(Boolean);
				if (details.length) item.createSpan({ cls: "x-clipper-update-details", text: details.join(" · ") });
			}
			if (matched.length > PREVIEW_LIMIT) previewList.createEl("li", { cls: "x-clipper-update-empty", text: `and ${matched.length - PREVIEW_LIMIT} more` });
		};

		const body = posts.body;
		new Setting(body).setName("Date").setDesc("Saved or posted within a range. A note without that date is left out.").addDropdown((dropdown) => dropdown
			.addOption("any", "Any date").addOption("saved", "Saved").addOption("posted", "Posted").setValue(dateMode)
			.onChange((value) => { dateMode = value === "saved" || value === "posted" ? value : "any"; refresh(); }));
		for (const [name, desc, bound] of [["From", "Empty: no start.", "from"], ["Until", "Empty: no end.", "until"]] as const) {
			rows[bound] = new Setting(body).setName(name).setDesc(desc).addText((text) => {
				text.inputEl.type = "datetime-local";
				text.onChange((value) => { bounds[bound] = value; refresh(); });
			});
		}
		new Setting(body).setName("Tags").setDesc("Any of these tags, nested tags included.").addText((text) => {
			const setTags = (value: string): void => { filter.tags = value.split(/\s+/).filter(Boolean); refresh(); };
			text.setPlaceholder("#tag").onChange(setTags);
			noAutofill(text.inputEl);
			new TagSuggest(app, text.inputEl, setTags);
		});
		new Setting(body).setName("Author").setDesc("Posts by any of these authors.").addText((text) => {
			const setAuthors = (value: string): void => { filter.authors = value.split(/[\s,]+/).filter(Boolean); refresh(); };
			text.setPlaceholder("@username").onChange(setAuthors);
			noAutofill(text.inputEl);
			new WordSuggest(app, text.inputEl, () => savedAuthors(notes), "@", /^[@\uff20]/, setAuthors);
		});
		new Setting(body).setName("Property").setDesc("Notes with this property; with a value, notes whose property contains it.")
			.addText((text) => text.setPlaceholder("Name, e.g. author_handle").onChange((value) => { filter.property = value; refresh(); }))
			.addText((text) => { rows.value = text.setPlaceholder("Contains (optional)").onChange((value) => { filter.value = value; refresh(); }); });
		const quoted = notes.filter((note) => note.facts.quoted).length;
		if (quoted) {
			new Setting(body).setName("Quoted posts' notes").setDesc(`Include the ${plural(quoted, "note")} in the “quoted” folder.`)
				.addToggle((toggle) => toggle.setValue(filter.includeQuoted).onChange((value) => { filter.includeQuoted = value; refresh(); }));
		}

		if (downloadsSection) {
			const toggles = [
				["images", "Download images again", "Off: the note keeps the image files it has."],
				["videos", "Download videos again", "Off: the note keeps the video files it has. Videos are the longest downloads."],
				["covers", "Download covers again", "Video thumbnails and link previews. Off: the note keeps its cover file, and linked pages are not read."],
			] as const;
			for (const [kind, name, desc] of toggles) {
				if (!downloads[kind]) continue;
				new Setting(downloadsSection.body).setName(name).setDesc(desc).addToggle((toggle) => toggle.setValue(media[kind]).onChange((value) => { media[kind] = value; refresh(); }));
			}
		}

		new Setting(footer)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((button) => { submit = button.setWarning().onClick(() => { const chosen = matching(); if (chosen.length) { this.chosen = { notes: chosen, media: { ...media } }; this.close(); } }); });
		refresh();
	}
	onClose(): void { this.resolve(this.chosen); }
}

// Asks before contacting t.co. Closing the dialog keeps the t.co links.
export class ShortLinkModal extends Modal {
	private choice: ShortLinkChoice = { expand: false, remember: false };
	// `posts` is set in a batch: how many of its posts contain the links.
	constructor(app: App, count: number, private resolve: (choice: ShortLinkChoice) => void, posts?: number) {
		super(app);
		this.setTitle("Expand shortened links?");
		const links = count === 1 ? "1 shortened t.co link" : `${count} shortened t.co links`;
		const subject = posts === undefined ? "This post still contains" : posts === 1 ? "1 post in this batch still contains" : `${posts} posts in this batch still contain`;
		this.contentEl.createEl("p", { text: `${subject} ${links}. X Clipper can look up where ${count === 1 ? "it leads" : "they lead"} and save the full ${count === 1 ? "URL" : "URLs"} instead.` });
		this.contentEl.createEl("p", { text: "This sends one request per link to t.co, X's link shortener. The linked sites themselves are not visited. Links that cannot be resolved stay as they are.", cls: "setting-item-description" });
		let remember = false;
		new Setting(this.contentEl).setName("Remember my choice").setDesc("Change it later in the settings under Expand remaining t.co links.").addToggle((toggle) => toggle.setValue(false).onChange((value) => { remember = value; }));
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Keep t.co links").onClick(() => { this.choice = { expand: false, remember }; this.close(); }))
			.addButton((button) => button.setButtonText("Expand links").setCta().onClick(() => { this.choice = { expand: true, remember }; this.close(); }));
	}
	onClose(): void { this.resolve(this.choice); }
}

// Keeps password managers and browser autofill away from the clip dialog's fields.
// Each manager reads its own attribute; autocomplete="off" covers the system one.
function noAutofill(el: HTMLInputElement | HTMLTextAreaElement): void {
	for (const [name, value] of [["autocomplete", "off"], ["autocorrect", "off"], ["autocapitalize", "off"], ["spellcheck", "false"],
		["data-1p-ignore", "true"], ["data-lpignore", "true"], ["data-bwignore", "true"], ["data-form-type", "other"]]) el.setAttribute(name, value);
}

// A "Tags" field that suggests the vault's tags while typing, with the recent
// tags under it as buttons that add or remove themselves. `value` reads the field.
function addTagField(app: App, container: HTMLElement, initial: string, recent: string[]): { value: () => string; input: TextComponent; suggesting: () => boolean } {
	let tags = initial;
	let field: TextComponent | undefined;
	let suggest: TagSuggest | undefined;
	const buttons = new Map<string, HTMLButtonElement>();
	const sync = (): void => {
		const selected = new Set(normalizeTags(tags.trim().split(/\s+/)).map((tag) => tag.toLowerCase()));
		for (const [tag, button] of buttons) {
			const active = selected.has(tag.toLowerCase());
			button.classList.toggle("x-clipper-tag-btn-active", active);
			button.setAttribute("aria-pressed", String(active));
		}
	};
	new Setting(container).setName("Tags").setDesc("Space-separated tags, for example #tools #art/rigging").addText((input) => {
		field = input;
		noAutofill(input.inputEl);
		input.setValue(tags).setPlaceholder("#tools #art/rigging").onChange((value) => { tags = value; sync(); });
		suggest = new TagSuggest(app, input.inputEl, (value) => { tags = value; sync(); });
	});
	if (recent.length) {
		const suggestions = container.createDiv({ cls: "x-clipper-tag-suggest" });
		suggestions.createEl("div", { text: "Recent tags:", cls: "x-clipper-tag-suggest-label" });
		const row = suggestions.createDiv({ cls: "x-clipper-tag-buttons" });
		for (const tag of recent) {
			const button = row.createEl("button", { text: `#${tag}`, cls: "x-clipper-tag-btn", attr: { type: "button" } });
			buttons.set(tag, button);
			button.addEventListener("click", () => {
				const current = normalizeTags(tags.trim().split(/\s+/).filter(Boolean));
				const selected = current.some((item) => item.toLowerCase() === tag.toLowerCase());
				tags = (selected ? current.filter((item) => item.toLowerCase() !== tag.toLowerCase()) : [...current, tag]).map((item) => `#${item}`).join(" ");
				field?.setValue(tags);
				sync();
			});
		}
	}
	sync();
	return { value: () => tags, input: field as TextComponent, suggesting: () => Boolean(suggest?.isShowing) };
}

// Keeps a dialog above the on-screen keyboard: when the keyboard covers its
// bottom (its buttons), the dialog moves up, but not past the top of the window.
// The covered height comes from the visual viewport, or from the app's keyboard
// events (Obsidian on phones) when the window itself does not shrink. Returns
// a function that stops it.
type AppKeyboardEvent = Event & { keyboardHeight?: number };
export function liftAboveKeyboard(dialog: HTMLElement, win: Window): () => void {
	const GAP = 8;
	const fullHeight = win.innerHeight;
	let reported = 0, lift = 0;
	const update = (): void => {
		const viewport = win.visualViewport;
		const byViewport = viewport ? win.innerHeight - viewport.height - viewport.offsetTop : 0;
		// The keyboard's height counts only for the part the shrunk window does not already leave out.
		const byEvent = reported - Math.max(0, fullHeight - win.innerHeight);
		const covered = Math.max(0, byViewport, byEvent);
		const rect = dialog.getBoundingClientRect();
		const top = rect.top + lift, bottom = rect.bottom + lift;
		lift = covered ? Math.max(0, Math.min(bottom - (win.innerHeight - covered - GAP), top - GAP)) : 0;
		dialog.style.transform = lift ? `translateY(-${lift}px)` : "";
	};
	const show = (event: AppKeyboardEvent): void => { reported = Number(event.keyboardHeight) || 0; update(); };
	const hide = (): void => { reported = 0; update(); };
	const listeners: Array<[EventTarget, string, (event: Event) => void]> = [
		[win, "keyboardWillShow", show], [win, "keyboardDidShow", show], [win, "keyboardWillHide", hide], [win, "keyboardDidHide", hide], [win, "resize", update],
		...(win.visualViewport ? [[win.visualViewport, "resize", update], [win.visualViewport, "scroll", update]] as Array<[EventTarget, string, () => void]> : []),
	];
	for (const [target, type, listener] of listeners) target.addEventListener(type, listener);
	update();
	return () => { for (const [target, type, listener] of listeners) target.removeEventListener(type, listener); dialog.style.transform = ""; };
}

// Asks for tags for a post shared from another app (an obsidian://x-clipper link).
// Resolves with the typed tags ("" for none), or null for Cancel or a close
// (nothing is saved). On phones it stays above the on-screen keyboard.
export class ShareTagsModal extends Modal {
	private result: string | null = null;
	private unlift?: () => void;
	constructor(app: App, recent: string[], private readonly resolve: (tags: string | null) => void) {
		super(app);
		this.setTitle("Add tags");
		this.modalEl.classList.add("x-clipper-share-tags");
		const tags = addTagField(app, this.contentEl, "", recent);
		const confirm = (): void => {
			try { parseManualTags(tags.value()); }
			catch (error) { new Notice(errorMessage(error)); return; }
			this.result = tags.value();
			this.close();
		};
		tags.input.inputEl.addEventListener("keydown", (event: KeyboardEvent) => { if (event.key === "Enter" && !tags.suggesting()) { event.preventDefault(); confirm(); } });
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Cancel").setTooltip("Do not save the post").onClick(() => this.close()))
			.addButton((button) => button.setButtonText("Confirm").setCta().onClick(confirm));
	}
	onOpen(): void {
		// The dialog's own window (Obsidian sets `win` on every element).
		const win = (this.modalEl as HTMLElement & { win?: Window }).win;
		if (win) this.unlift = liftAboveKeyboard(this.modalEl, win);
	}
	onClose(): void { this.unlift?.(); this.resolve(this.result); }
}

// What the clip dialog asks for. The dialog closes once it is sent.
export interface ClipRequest { urls: string[]; tags: string; shouldOpen: boolean; thread: boolean }
export type ClipSubmit = (request: ClipRequest) => void;

export class ClipPostModal extends Modal {
	// The Tags field starts empty; the tags of the latest saved posts are offered under it.
	// `initialUrls` and `initialTags` prefill the dialog when it reopens with failed links.
	constructor(app: App, onSubmit: ClipSubmit, openAfterSave = false, recentTags: string[] = [], clipThreads = false, initialUrls = "", initialTags = "") {
		super(app);
		this.setTitle("Clip post");
		let url = initialUrls;

		let shouldOpen = openAfterSave;
		let thread = clipThreads;
		let submitButton: ButtonComponent | undefined;
		const linkCount = (): number => url.split(/[\s,]+/).filter(Boolean).length;
		const syncSubmit = (): void => { submitButton?.setButtonText(linkCount() > 1 ? `Clip ${linkCount()} posts` : "Clip post"); };
		const setUrl = (value: string): void => { url = value; urlInput.setValue(value); syncSubmit(); };
		new Setting(this.contentEl).setName("Post URLs").setDesc("Enter one or more post links, one per line");
		const controls = this.contentEl.createDiv({ cls: "x-clipper-controls-row" });
		const urlInput = new TextAreaComponent(controls).setPlaceholder("https://x.com/username/status/...").onChange((value) => { url = value; syncSubmit(); });
		urlInput.inputEl.classList.add("x-clipper-text");
		urlInput.inputEl.rows = 3;
		if (url) urlInput.setValue(url);
		noAutofill(urlInput.inputEl);
		// The paste button adds the clipboard on a new line, so links can be collected one by one.
		new ButtonComponent(controls).setIcon("paste").setTooltip("Paste from clipboard").onClick(async () => {
			try {
				const value = await navigator.clipboard.readText();
				if (value.trim()) setUrl(url.trim() ? `${url.trimEnd()}\n${value.trim()}` : value.trim());
				else new Notice("Clipboard is empty");
			} catch { new Notice("Failed to read clipboard"); }
		});
		const tags = addTagField(app, this.contentEl, initialTags, recentTags);
		new Setting(this.contentEl).setName("Clip whole thread").setDesc("Save the author's whole thread in one note, from any of its posts").addToggle((toggle) => toggle.setValue(thread).onChange((value) => { thread = value; }));
		new Setting(this.contentEl).setName("Open after saving").addToggle((toggle) => toggle.setValue(shouldOpen).onChange((value) => { shouldOpen = value; }));
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Close").onClick(() => this.close()))
			.addButton((button) => (submitButton = button).setButtonText(linkCount() > 1 ? `Clip ${linkCount()} posts` : "Clip post").setCta().onClick(() => {
				let urls: string[];
				try { urls = parsePostUrls(url); parseManualTags(tags.value()); }
				catch (error) { new Notice(`Could not save post: ${errorMessage(error)}`); return; }
				this.close();
				onSubmit({ urls, tags: tags.value(), shouldOpen, thread });
			}));
		urlInput.inputEl.addEventListener("keydown", (event: KeyboardEvent) => {
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submitButton?.buttonEl.click(); }
		});
	}
}
