import { App, Modal, Setting, TextComponent, TextAreaComponent, ButtonComponent, Notice } from "obsidian";
import { normalizeTags, parseManualTags } from "./constants";
import { parsePostUrls } from "./post-source";
import { errorMessage } from "./types";
import { ClipProgressPanel } from "./progress";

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

// "Downloading" reports a long video download (bytes received of total, 0 if
// unknown) until "Downloaded"; it goes on if the dialog is closed.
export interface DownloadProgress { title: string; status: string; cancel(): void; }
export type ClipProgress = (step: "Fetching" | "Saving" | "Downloading" | "Downloaded", current: number, total: number, download?: DownloadProgress) => void;
// Resolves with the links that could not be clipped; they stay in the dialog.
export type ClipSubmit = (urls: string[], shouldOpen: boolean, tags: string, progress: ClipProgress, thread: boolean) => Promise<string[]>;

export class ClipPostModal extends Modal {
	private shown = false;
	private whenHidden?: () => void;
	onOpen(): void { this.shown = true; }
	onClose(): void { this.shown = false; this.whenHidden?.(); }
	// `initialUrls` prefills the links, as when the dialog reopens with failed links.
	constructor(app: App, onSubmit: ClipSubmit, openAfterSave = false, suggestedTags: string[] = [], lastUsedTags: string[] = [], clipThreads = false, initialUrls = "") {
		super(app);
		this.setTitle("Clip post");
		let url = initialUrls;

		let tags = normalizeTags(lastUsedTags).map((tag) => `#${tag}`).join(" ");
		let shouldOpen = openAfterSave;
		let thread = clipThreads;
		let busy = false;
		const buttons = new Map<string, HTMLButtonElement>();
		const syncButtons = (): void => {
			const selected = new Set(normalizeTags(tags.trim().split(/\s+/)).map((tag) => tag.toLowerCase()));
			for (const [tag, button] of buttons) {
				const active = selected.has(tag.toLowerCase());
				button.classList.toggle("x-post-saver-tag-btn-active", active);
				button.setAttribute("aria-pressed", String(active));
				button.disabled = busy;
			}
		};
		let submitButton: ButtonComponent | undefined;
		const linkCount = (): number => url.split(/[\s,]+/).filter(Boolean).length;
		const syncSubmit = (): void => { if (!busy) submitButton?.setButtonText(linkCount() > 1 ? `Clip ${linkCount()} posts` : "Clip post"); };
		const setUrl = (value: string): void => { url = value; urlInput.setValue(value); syncSubmit(); };
		new Setting(this.contentEl).setName("Post URLs").setDesc("Enter one or more post links, one per line");
		const controls = this.contentEl.createDiv({ cls: "x-post-saver-controls-row" });
		const urlInput = new TextAreaComponent(controls).setPlaceholder("https://x.com/username/status/...").onChange((value) => { url = value; syncSubmit(); });
		urlInput.inputEl.classList.add("x-post-saver-text");
		urlInput.inputEl.rows = 3;
		if (url) urlInput.setValue(url);
		noAutofill(urlInput.inputEl);
		// The paste button adds the clipboard on a new line, so links can be collected one by one.
		const paste = new ButtonComponent(controls).setIcon("paste").setTooltip("Paste from clipboard").onClick(async () => {
			try {
				const value = await navigator.clipboard.readText();
				if (!busy && value.trim()) setUrl(url.trim() ? `${url.trimEnd()}\n${value.trim()}` : value.trim());
				else if (!busy) new Notice("Clipboard is empty");
			} catch { new Notice("Failed to read clipboard"); }
		});
		let tagInput: TextComponent;
		new Setting(this.contentEl).setName("Tags").setDesc("Space-separated tags, for example #tools #art/rigging").addText((input) => {
			tagInput = input;
			noAutofill(input.inputEl);
			input.setValue(tags).setPlaceholder("#tools #art/rigging").onChange((value) => { tags = value; syncButtons(); });
		});
		const candidates = normalizeTags([...lastUsedTags, ...suggestedTags]);
		if (candidates.length) {
			const container = this.contentEl.createDiv({ cls: "x-post-saver-tag-suggest" });
			container.createEl("div", { text: "Recent tags:", cls: "x-post-saver-tag-suggest-label" });
			const row = container.createDiv({ cls: "x-post-saver-tag-buttons" });
			for (const tag of candidates) {
				const button = row.createEl("button", { text: `#${tag}`, cls: "x-post-saver-tag-btn", attr: { type: "button" } });
				buttons.set(tag, button);
				button.addEventListener("click", () => {
					if (busy) return;
					const current = normalizeTags(tags.trim().split(/\s+/).filter(Boolean));
					const selected = current.some((item) => item.toLowerCase() === tag.toLowerCase());
					tags = (selected ? current.filter((item) => item.toLowerCase() !== tag.toLowerCase()) : [...current, tag]).map((item) => `#${item}`).join(" ");
					tagInput.setValue(tags);
					syncButtons();
				});
			}
		}
		new Setting(this.contentEl).setName("Clip whole thread").setDesc("Save the author's whole thread in one note, from any of its posts").addToggle((toggle) => toggle.setValue(thread).onChange((value) => { thread = value; }));
		new Setting(this.contentEl).setName("Open after saving").addToggle((toggle) => toggle.setValue(shouldOpen).onChange((value) => { shouldOpen = value; }));
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Close").setTooltip("Closing the dialog does not cancel an active save. Links that fail reopen it.").onClick(() => this.close()))
			.addButton((button) => (submitButton = button).setButtonText(linkCount() > 1 ? `Clip ${linkCount()} posts` : "Clip post").setCta().onClick(async () => {
			if (busy) return;
			let urls: string[] = [];
			// Closed during the save (by a long download or by hand): reopen with the failed links.
			const reopen = (failed: string[]): void => new ClipPostModal(app, onSubmit, shouldOpen, suggestedTags, normalizeTags(tags.trim().split(/\s+/).filter(Boolean)), thread, failed.join("\n")).open();
			try {
				urls = parsePostUrls(url);
				parseManualTags(tags);
				busy = true;
				button.setDisabled(true).setButtonText("Clipping...");
				startProgress();
				urlInput.setDisabled(true);
				tagInput.setDisabled(true);
				paste.setDisabled(true);
				syncButtons();
				const failed = await onSubmit(urls, shouldOpen, tags, showProgress, thread);
				finishProgress();
				if (!failed.length) { this.close(); return; }
				if (!this.shown) { reopen(failed); return; }
				url = failed.join("\n");
				urlInput.setValue(url);
			} catch (error) {
				new Notice(`Could not save post: ${errorMessage(error)}`);
				if (busy && !this.shown) reopen(urls);
			}
			finally {
				busy = false;
				endProgress();
				button.setDisabled(false);
				syncSubmit();
				urlInput.setDisabled(false);
				tagInput.setDisabled(false);
				paste.setDisabled(false);
				syncButtons();
			}
		}));
		// Progress of the whole clip, under the buttons. Closing the dialog during the
		// clip moves it to a notice, which stays until the clip ends.
		const progressHost = this.contentEl.createDiv({ cls: "x-clipper-download-dialog" });
		progressHost.hide();
		let panel: ClipProgressPanel | undefined;
		let backgroundNotice: Notice | undefined;
		let finished = false;
		const startProgress = (): void => {
			finished = false;
			panel = new ClipProgressPanel();
			progressHost.empty();
			panel.attach(progressHost, (row) => {
				const background = row.createEl("button", { text: "Continue in background", attr: { type: "button" } });
				background.addEventListener("click", () => this.close());
			});
			progressHost.show();
		};
		const showProgress: ClipProgress = (...args) => panel?.update(...args);
		const finishProgress = (): void => { finished = true; panel?.finish(); };
		this.whenHidden = (): void => {
			if (!busy || !panel || finished || backgroundNotice) return;
			backgroundNotice = new Notice("", 0);
			const box = backgroundNotice.messageEl.createDiv({ cls: "x-clipper-download-notice" });
			// A click on the notice would hide it while the clip goes on.
			box.addEventListener("click", (event) => event.stopPropagation());
			panel.attach(box);
		};
		const endProgress = (): void => {
			progressHost.hide();
			backgroundNotice?.hide();
			backgroundNotice = undefined;
			panel = undefined;
		};
		urlInput.inputEl.addEventListener("keydown", (event: KeyboardEvent) => {
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submitButton?.buttonEl.click(); }
		});
		syncButtons();
	}
}
