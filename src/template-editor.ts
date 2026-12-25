import { App, ButtonComponent, Component, DropdownComponent, ItemView, MarkdownRenderer, Modal, Notice, Setting, TextAreaComponent, TextComponent } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import type XClipperPlugin from "./main";
import { DEFAULT_FRONTMATTER_TEMPLATE, DEFAULT_LABELS, DEFAULT_NOTE_TEMPLATE, normalizeLabels } from "./constants";
import type { NoteLabels, XClipperSettings } from "./constants";
import { compileTemplates, isYamlVariable, missingPluginProperties, PLUGIN_PROPERTIES, previewData, renderFileName, renderNote, VARIABLE_GROUPS } from "./note-template";
import { errorMessage } from "./types";
import type { NoteData } from "./types";

export const TEMPLATE_EDITOR_VIEW = "x-clipper-template-editor";

const LABEL_FIELDS: ReadonlyArray<[keyof NoteLabels, string, string]> = [
	["title", "[title] variable", "Value of [title] for regular posts. [name:N] shortens a value to N characters with …. Variables: [author_name], [author_screen_name], [post_id], [posted_display], [saved_display], [post_text], [lang] and more."],
	["articleTitle", "[title] variable for X Articles", "Value of [title] for X Articles. [article_title] is the headline; leave as is to use it."],
	["author", "Author label", "Prefix of [author_line]. Leave empty for the author link alone."],
	["original", "Original post label", "Prefix of [original_line]. Leave empty for the link alone."],
	["originalLink", "Original post link text", "Text of the link to the post in [original_line]."],
	["saved", "Saved label", "Prefix of [saved_line]. The date format is set in the plugin settings."],
	["image", "Image link label", "Images shown as links are named \"<label> <number>\"."],
	["video", "Video link label", "Videos shown as links are named \"<label> <number>\"."],
	["downloadFailed", "Download failed note", "Added in parentheses to links of media that could not be downloaded. Leave empty to omit."],
	["mediaExcluded", "Excluded media note", "Shown in place of a media removed from the post, as \"<label> <number> (<note>)\". Leave empty for \"<label> <number>\" alone."],
	["posted", "Posted label", "Prefix of [posted_line], the time the post was published."],
	["replyingTo", "Replying to label", "Prefix of [reply_line], shown when the post is a reply."],
	["quoteLink", "Quoted post link", "Link to the quoted post, after the quoted author's @handle in [quote_block]."],
	["communityNote", "Community note title", "Callout title of [community_note_block]."],
	["poll", "Poll title", "First line of [poll_block]."],
	["pollVotes", "Poll votes word", "Shown after the vote count in [poll_block], e.g. \"1,234 votes\"."],
	["translatedTab", "Translation tab title", "Title of the translation's tab when a post is translated. [source_language] is the original's language, e.g. Spanish."],
	["originalTab", "Original tab title", "Title of the original text's tab when a post is translated."],
	["stats", "Stats format", "Value of [stats_line]. Segments separated by \" · \" are dropped when their number is unavailable. Variables: [likes], [reposts], [replies], [quotes], [bookmarks], [views]."],
];

// Preview the layout without requesting remote images or opening local embeds.
// The source tab still shows the exact output that would be saved.
export function preparePreviewMarkdown(markdown: string, data?: NoteData): string {
	const html = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	const placeholder = (source: string, requestedWidth?: number): string => {
		const item = data?.media.find((media) => media.localPath === source || media.sourceUrl === source);
		const ratio = item?.width && item.height && Number.isFinite(item.width) && Number.isFinite(item.height) && item.width > 0 && item.height > 0 ? `${item.width}/${item.height}` : "";
		const label = ratio && item?.width && item.height ? item.width === item.height ? "Square" : item.width > item.height ? "Landscape" : "Portrait" : "Media";
		const width = requestedWidth || (item?.width && Number.isFinite(item.width) ? Math.min(10000, item.width) : 480);
		const caption = `${requestedWidth ? `Display width: ${requestedWidth}px` : ratio ? "Original size" : "Dimensions unavailable"}${ratio ? "" : " (aspect ratio unknown)"}`;
		return `\n<div class="x-clipper-media-placeholder" data-preview-width="${width}" data-preview-ratio="${ratio}"><strong>${label} preview</strong><span>${html(caption)}</span><span>${html(item ? "Shared image / video sizing" : source)}</span></div>\n`;
	};
	const width = (value: string | undefined): number | undefined => value && /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 10000 ? Number(value) : undefined;
	// Escape HTML, but keep <https://…> autolinks and [text](<https://…>) destinations.
	const output = markdown
		.replace(/<(?!https?:\/\/[^\s<>"]*>)/g, "&lt;")
		.replace(/!\[\[([^\]\n]+)\]\]/g, (_match, path: string) => {
			const [source, size] = path.split("|");
			return placeholder(source, width(size));
		})
		// Profile pictures sit inline in the author header; keep them inline.
		.replace(/!\[[^\]\n]*\]\((?:<|&lt;)?https:\/\/pbs\.twimg\.com\/profile_images\/[^)\n]*\)/g, '<span class="x-clipper-avatar-placeholder" aria-label="Profile picture"></span>')
		.replace(/!\[([^\]\n]*)\]\(([^)\n]*)\)/g, (_match, label: string, url: string) => placeholder(url.replace(/^(?:<|&lt;)|>$/g, ""), width(label.split("|")[1])))
		.replace(/\\*!\[/g, "\\!\\[");
	// Compare adjacent orientation samples in one group, preserving headings and
	// other template content between separate media sections.
	const card = '<div class="x-clipper-media-placeholder"[^>]*><strong>[^<]*</strong><span>[^<]*</span><span>[^<]*</span></div>';
	return output.replace(new RegExp(`(${card})(?:\\s*${card})+`, "g"), (group) => `\n<div class="x-clipper-media-preview-group">\n${group}\n</div>\n`);
}

function sizePreviewPlaceholders(element: HTMLElement): void {
	for (const placeholder of Array.from(element.querySelectorAll<HTMLElement>(".x-clipper-media-placeholder"))) {
		const width = placeholder.getAttribute("data-preview-width") || "";
		const ratio = placeholder.getAttribute("data-preview-ratio") || "";
		if (/^\d+$/.test(width) && Number(width) >= 1 && Number(width) <= 10000) placeholder.setCssStyles({ width: `${width}px` });
		if (/^\d+\/\d+$/.test(ratio)) placeholder.setCssStyles({ aspectRatio: ratio });
	}
}

export class TemplateEditor extends Component {
	private body: string;
	private yaml: string;
	private labels: NoteLabels;
	private labelInputs = new Map<keyof NoteLabels, TextComponent>();
	private fileNamePreview!: HTMLElement;
	private insertTarget: "body" | "yaml" = "body";
	private savedSignature: string;
	private previewMode = "rendered";
	private sequence = 0;
	private closed = false;
	private saving = false;
	private valid = false;
	private timer?: number;
	private previewOwner?: Component;
	private bodyInput!: TextAreaComponent;
	private yamlInput!: TextAreaComponent;
	private propertiesNote!: HTMLElement;
	private saveButton!: ButtonComponent;
	private resetButton!: ButtonComponent;
	private feedback!: HTMLElement;
	private previewEl!: HTMLElement;
	private yamlPreview!: HTMLElement;

	constructor(private app: App, private plugin: XClipperPlugin, private container: HTMLElement, private closeEditor: () => void) {
		super();
		this.body = plugin.settings.templateMode === "default" ? DEFAULT_NOTE_TEMPLATE : plugin.settings.noteTemplate;
		this.yaml = plugin.settings.templateMode === "default" ? DEFAULT_FRONTMATTER_TEMPLATE : plugin.settings.frontmatterTemplate;
		this.labels = normalizeLabels(plugin.settings.labels);
		this.savedSignature = this.signature();
	}

	private signature(settings?: XClipperSettings): string {
		return settings ? JSON.stringify([settings.noteTemplate, settings.frontmatterTemplate, settings.labels])
			: JSON.stringify([this.body, this.yaml, normalizeLabels(this.labels)]);
	}
	private draft(): XClipperSettings {
		return {
			...this.plugin.settings,
			templateMode: this.body === DEFAULT_NOTE_TEMPLATE && this.yaml === DEFAULT_FRONTMATTER_TEMPLATE ? "default" : "custom",
			noteTemplate: this.body, frontmatterTemplate: this.yaml,
			labels: normalizeLabels(this.labels),
		};
	}
	private validate(settings = this.draft()): ReturnType<typeof compileTemplates> {
		const compiled = compileTemplates(settings);
		for (const sample of ["media", "text", "quotes"]) renderNote(previewData(settings, sample), settings, compiled);
		return compiled;
	}

	onload(): void {
		this.container.empty();
		this.container.classList.add("x-clipper-template-workspace");
		const header = this.container.createDiv({ cls: "x-clipper-template-header" });
		header.createEl("h2", { text: "Note template" });
		header.createEl("p", { text: "Edit on the left and preview on the right. Changes are saved only when you select Save template." });
		const columns = this.container.createDiv({ cls: "x-clipper-template-columns" });
		const editor = columns.createDiv({ cls: "x-clipper-template-pane x-clipper-template-inputs" });
		editor.createEl("h3", { text: "Template" });
		new Setting(editor).setName("Note title").setDesc("The note's file name, which Obsidian shows as its title. [post_text:80] keeps the first 80 characters and adds … when the text is longer; links are left out, and X Articles use their headline. Any variable works, e.g. [author_name] - [post_text:30] or [posted_display] [author_screen_name]. \" (post ID)\" is added only if the YAML has no post_url property.").addText((input) => {
			this.labelInputs.set("fileName", input);
			input.setPlaceholder(DEFAULT_LABELS.fileName).setValue(this.labels.fileName).onChange((value) => { this.labels = { ...this.labels, fileName: value }; this.schedulePreview(); });
			input.inputEl.setAttribute("aria-label", "Note title");
			input.inputEl.classList.add("x-clipper-template-title");
		});
		new Setting(editor).setName("Note title for X Articles").setDesc("Used instead of Note title when the post is an X Article. Default: the full headline, [article_title].").addText((input) => {
			this.labelInputs.set("articleFileName", input);
			input.setPlaceholder(DEFAULT_LABELS.articleFileName).setValue(this.labels.articleFileName).onChange((value) => { this.labels = { ...this.labels, articleFileName: value }; this.schedulePreview(); });
			input.inputEl.setAttribute("aria-label", "Note title for X Articles");
		});
		new Setting(editor).setName("Markdown body").setDesc("Use [name] and [if name]...[/if]. Editing automatically creates a custom template.").addTextArea((input) => {
			this.bodyInput = input;
			input.setValue(this.body).onChange((value) => { this.body = value; this.schedulePreview(); });
			input.inputEl.classList.add("x-clipper-template-editor", "x-clipper-template-body");
			input.inputEl.setAttribute("aria-label", "Markdown note template");
			input.inputEl.addEventListener("focus", () => { this.insertTarget = "body"; });
			input.inputEl.spellcheck = false;
		});
		new Setting(editor).setName("YAML frontmatter").setDesc('Without --- delimiters. Quote placeholders, e.g. tags: "[tags]". Empty removes frontmatter.').addTextArea((input) => {
			this.yamlInput = input;
			input.setValue(this.yaml).onChange((value) => { this.yaml = value; this.renderPropertiesNote(); this.schedulePreview(); });
			input.inputEl.classList.add("x-clipper-template-editor", "x-clipper-template-yaml");
			input.inputEl.setAttribute("aria-label", "YAML frontmatter template");
			input.inputEl.addEventListener("focus", () => { this.insertTarget = "yaml"; });
			input.inputEl.spellcheck = false;
		});
		this.propertiesNote = editor.createDiv({ cls: "x-clipper-template-properties setting-item-description" });
		this.renderPropertiesNote();
		this.renderVariablePicker(editor);
		const texts = editor.createEl("details", { cls: "x-clipper-template-help x-clipper-template-labels" });
		texts.open = true;
		texts.createEl("summary", { text: "Labels" });
		for (const [key, name, description] of LABEL_FIELDS) {
			new Setting(texts).setName(name).setDesc(description).addText((input) => {
				this.labelInputs.set(key, input);
				input.setPlaceholder(DEFAULT_LABELS[key]).setValue(this.labels[key]).onChange((value) => { this.labels = { ...this.labels, [key]: value }; this.schedulePreview(); });
				input.inputEl.setAttribute("aria-label", name);
			});
		}
		const help = editor.createEl("details", { cls: "x-clipper-template-help" });
		help.createEl("summary", { text: "Syntax details" });
		help.createEl("p", { text: "Use [tags_inline] and [media]/[images]/[videos] to display lists. *_paths contain successful downloads only. [image_links]/[video_links] explicitly include URL links even with omit selected. A whole quoted YAML placeholder preserves its type. Use flat values/lists and plain keys; quote literal dates. Backslash before a bracket token keeps it literal. Only listed bracket names are variables; other labels, Markdown links and [[wiki links]] remain unchanged. Legacy {{name}} and {{#if name}}...{{/if}} also work. Nested conditions, else, scripts, YAML anchors and duplicate keys are not supported." });
		const sizing = editor.createEl("details", { cls: "x-clipper-template-help" });
		sizing.createEl("summary", { text: "Image and video display sizes" });
		sizing.createEl("pre", { text: "[media landscape=640 portrait=x640]\n\n[media size=480 landscape=640 portrait=x640 square=480]", cls: "x-clipper-template-source" });
		sizing.createEl("p", { text: "Use one [media] placeholder to share sizes between images and videos. landscape is horizontal; portrait is vertical. Sizes are pixels: 640 fixes width, x640 fixes height, 640x480 fits inside a box. Aspect ratio is preserved; narrow panes can reduce the display width. Use size=640 as a fallback when dimensions are unknown. Square media uses square, then landscape, then size. These options change display only, not the downloaded files. Remote videos remain links." });
		const preview = columns.createDiv({ cls: "x-clipper-template-pane x-clipper-template-output" });
		preview.createEl("h3", { text: "Live preview" });
		const toolbar = preview.createDiv({ cls: "x-clipper-template-preview-controls" });
		const viewField = toolbar.createEl("label", { cls: "x-clipper-template-preview-field" });
		viewField.createSpan({ text: "View" });
		const viewSelect = new DropdownComponent(viewField).addOption("rendered", "Rendered note").addOption("source", "Markdown source").setValue(this.previewMode).onChange((value) => { this.previewMode = value; this.schedulePreview(); });
		viewSelect.selectEl.setAttribute("aria-label", "Preview display mode");
		preview.createEl("p", { text: "One sample note with shared landscape and portrait media placeholders. Adjacent samples are shown side by side for comparison. HTML is displayed as text. No note or attachment is created.", cls: "x-clipper-template-preview-hint" });
		this.fileNamePreview = preview.createEl("p", { cls: "x-clipper-template-file-name" });
		this.yamlPreview = preview.createDiv({ cls: "x-clipper-template-yaml-preview" });
		this.previewEl = preview.createDiv({ cls: "x-clipper-template-rendered markdown-rendered" });
		const footer = this.container.createDiv({ cls: "x-clipper-template-footer" });
		this.feedback = footer.createEl("p", { cls: "x-clipper-template-feedback", attr: { role: "status", "aria-live": "polite" } });
		new Setting(footer).addButton((button) => button.setButtonText("Close").onClick(this.closeEditor))
			.addButton((button) => {
				this.resetButton = button;
				button.setButtonText("Reset draft to default").onClick(() => {
					if (this.saving) return;
					this.body = DEFAULT_NOTE_TEMPLATE;
					this.yaml = DEFAULT_FRONTMATTER_TEMPLATE;
					this.labels = { ...DEFAULT_LABELS };
					this.bodyInput.setValue(this.body);
					this.yamlInput.setValue(this.yaml);
					for (const [key, input] of this.labelInputs) input.setValue(this.labels[key]);
					this.schedulePreview();
				});
			}).addButton((button) => {
				this.saveButton = button;
				button.setButtonText("Save template").setCta().onClick(() => this.save());
			});
		void this.refreshPreview();
	}

	// Every variable with a short description; selecting one inserts it where the
	// cursor was in the last focused editor (as a property line in YAML).
	private renderVariablePicker(parent: HTMLElement): void {
		const picker = parent.createEl("details", { cls: "x-clipper-template-help x-clipper-variable-picker" });
		picker.open = true;
		picker.createEl("summary", { text: "Available variables" });
		picker.createEl("p", { text: "Select a variable to insert it at the cursor. In the YAML editor it is added as a property; ready-made lines and media are Markdown only. Wrap optional parts in [if name]...[/if] to hide them when the post has no value." });
		for (const group of VARIABLE_GROUPS) {
			picker.createEl("h4", { text: group.name, cls: "x-clipper-variable-group" });
			const list = picker.createDiv({ cls: "x-clipper-variable-list" });
			for (const [name, description] of group.variables) {
				const button = list.createEl("button", { cls: "x-clipper-variable", attr: { type: "button", title: `Insert [${name}]` } });
				button.createEl("code", { text: `[${name}]` });
				button.createSpan({ text: isYamlVariable(name) ? description : `${description} · Markdown only` });
				button.addEventListener("click", () => this.insertVariable(name));
			}
		}
	}

	insertVariable(name: string): void {
		if (this.saving) return;
		const yaml = this.insertTarget === "yaml" && isYamlVariable(name);
		const input = yaml ? this.yamlInput : this.bodyInput;
		const current = yaml ? this.yaml : this.body;
		if (yaml && new RegExp(`^${name}\\s*:`, "m").test(current)) { new Notice(`The YAML already has a ${name} property.`); return; }
		const element = input.inputEl;
		const start = typeof element.selectionStart === "number" ? element.selectionStart : current.length;
		const end = typeof element.selectionEnd === "number" ? element.selectionEnd : start;
		let snippet = `[${name}]`;
		if (yaml) {
			const before = current.slice(0, start);
			snippet = `${before && !before.endsWith("\n") ? "\n" : ""}${name}: "[${name}]"${current.slice(end).startsWith("\n") || end >= current.length ? "" : "\n"}`;
		}
		const next = current.slice(0, start) + snippet + current.slice(end);
		if (yaml) this.yaml = next; else this.body = next;
		input.setValue(next);
		element.focus?.();
		element.setSelectionRange?.(start + snippet.length, start + snippet.length);
		if (this.insertTarget === "yaml" && !yaml) new Notice(`[${name}] works in the Markdown body only, so it was inserted there.`);
		this.schedulePreview();
	}

	private schedulePreview(): void {
		this.sequence++;
		if (this.timer !== undefined) window.clearTimeout(this.timer);
		this.valid = false;
		this.saveButton.setDisabled(true);
		this.feedback.setText("Updating preview...");
		this.timer = window.setTimeout(() => { this.timer = undefined; void this.refreshPreview(); }, 150);
	}

	// Recommends the properties X Clipper reads back, and names the missing ones.
	private renderPropertiesNote(): void {
		const names = (essential: boolean): string => PLUGIN_PROPERTIES.filter((property) => property.essential === essential).map((property) => property.name).join(", ");
		this.propertiesNote.empty();
		this.propertiesNote.createEl("p", { text: `Keep ${names(true)} for X Clipper to work well; ${names(false)} are recommended.` });
		const missing = this.yaml.trim() ? missingPluginProperties(this.yaml) : PLUGIN_PROPERTIES;
		if (!missing.length) return;
		const list = this.propertiesNote.createEl("ul", { cls: "x-clipper-template-missing" });
		for (const property of missing) {
			const item = list.createEl("li", { cls: property.essential ? "mod-warning" : "" });
			item.createEl("code", { text: property.name });
			item.appendText(` is missing${property.essential ? "" : " (recommended)"}: ${property.use}.`);
		}
	}

	async refreshPreview(): Promise<void> {
		if (this.timer !== undefined) { window.clearTimeout(this.timer); this.timer = undefined; }
		const sequence = ++this.sequence;
		if (this.closed) return;
		let owner: Component | undefined;
		try {
			const settings = this.draft();
			const compiled = this.validate(settings);
			const sample = previewData(settings);
			const output = renderNote(sample, settings, compiled);
			const fileName = renderFileName(sample.post, sample.savedAt, settings, compiled);
			const match = output.match(/^---\n([\s\S]*?)\n---\n\n/);
			const content = match ? output.slice(match[0].length) : output;
			const stage = this.container.ownerDocument.adoptNode(createDiv());
			if (this.previewMode === "source") {
				stage.createEl("pre", { text: output, cls: "x-clipper-template-source" });
			} else {
				owner = new Component();
				owner.load();
				await MarkdownRenderer.render(this.app, preparePreviewMarkdown(content, sample), stage, `${settings.postsFolder ? settings.postsFolder + "/" : ""}__template_preview__.md`, owner);
				sizePreviewPlaceholders(stage);
			}
			if (sequence !== this.sequence || this.closed) { owner?.unload(); return; }
			this.previewOwner?.unload();
			this.previewOwner = owner;
			this.previewEl.replaceChildren(stage);
			this.fileNamePreview.setText(`Note title: ${fileName.replace(/\.md$/, "")}`);
			this.yamlPreview.empty();
			if (match && this.previewMode === "rendered") {
				const details = this.yamlPreview.createEl("details");
				details.createEl("summary", { text: "Frontmatter (stored at the top of the note)" });
				details.createEl("pre", { text: match[1], cls: "x-clipper-template-source" });
			}
			this.valid = true;
			this.feedback.setText(this.signature() === this.savedSignature ? "Preview is up to date. No unsaved changes." : "Preview is up to date. Unsaved changes.");
		} catch (error) {
			owner?.unload();
			if (sequence !== this.sequence || this.closed) return;
			this.previewOwner?.unload();
			this.previewOwner = undefined;
			this.previewEl.empty();
			this.yamlPreview.empty();
			this.fileNamePreview.setText("");
			this.valid = false;
			this.feedback.setText(`Invalid template: ${errorMessage(error)}`);
		} finally {
			if (sequence === this.sequence && !this.closed) this.saveButton.setDisabled(!this.valid || this.saving);
		}
	}

	async save(): Promise<void> {
		if (this.saving || this.closed) return;
		const { templateMode, noteTemplate, frontmatterTemplate, labels } = this.plugin.settings;
		const previous = { templateMode, noteTemplate, frontmatterTemplate, labels };
		try {
			const settings = this.draft();
			this.validate(settings);
			this.saving = true;
			this.saveButton.setDisabled(true);
			this.resetButton.setDisabled(true);
			this.bodyInput.setDisabled(true);
			this.yamlInput.setDisabled(true);
			for (const input of this.labelInputs.values()) input.setDisabled(true);
			this.plugin.settings.templateMode = settings.templateMode;
			this.plugin.settings.noteTemplate = settings.noteTemplate;
			this.plugin.settings.frontmatterTemplate = settings.frontmatterTemplate;
			this.plugin.settings.labels = settings.labels;
			await this.plugin.saveSettings();
			this.savedSignature = this.signature(settings);
			if (!this.closed) {
				const unusedMedia = (settings.downloadImages || settings.downloadVideos) && !/(?:\{\{\s*(?:media|images|videos|image_paths|video_paths)(?:\s+[^{}]*)?\s*\}\}|\[\s*(?:media|images|videos|image_paths|video_paths)(?:\s+[^\]\r\n]*)?\s*\])/.test(settings.noteTemplate + "\n" + settings.frontmatterTemplate);
				if (unusedMedia) new Notice("Template saved. Downloads are enabled but the template has no media/path variable. Disable downloads if attachments are unnecessary.");
				const missing = missingPluginProperties(settings.templateMode === "default" ? DEFAULT_FRONTMATTER_TEMPLATE : settings.frontmatterTemplate).filter((property) => property.essential);
				if (missing.length) new Notice(`Template saved without ${missing.map((property) => property.name).join(", ")}. X Clipper uses ${missing.length === 1 ? "this property" : "these properties"} to find, update and suggest tags for saved posts.`);
				this.feedback.setText("Template saved.");
				try { this.closeEditor(); }
				catch (error) { new Notice(`Template saved, but the editor could not be closed: ${errorMessage(error)}`); }
			}
		} catch (error) {
			Object.assign(this.plugin.settings, previous);
			if (!this.closed) this.feedback.setText(`Template not saved: ${errorMessage(error)}`);
		} finally {
			this.saving = false;
			if (!this.closed) {
				this.saveButton.setDisabled(!this.valid);
				this.resetButton.setDisabled(false);
				this.bodyInput.setDisabled(false);
				this.yamlInput.setDisabled(false);
				for (const input of this.labelInputs.values()) input.setDisabled(false);
			}
		}
	}

	onunload(): void {
		this.closed = true;
		this.sequence++;
		if (this.timer !== undefined) { window.clearTimeout(this.timer); this.timer = undefined; }
		this.previewOwner?.unload();
		this.container.empty();
	}
}

export class TemplateEditorView extends ItemView {
	private editor?: TemplateEditor;
	constructor(leaf: WorkspaceLeaf, private plugin: XClipperPlugin) { super(leaf); }
	getViewType(): string { return TEMPLATE_EDITOR_VIEW; }
	getDisplayText(): string { return "X Clipper template"; }
	getIcon(): string { return "file-code"; }
	onOpen(): Promise<void> {
		this.editor = new TemplateEditor(this.app, this.plugin, this.contentEl, () => this.leaf.detach());
		this.editor.load();
		return Promise.resolve();
	}
	onClose(): Promise<void> { this.editor?.unload(); return Promise.resolve(); }
}

export class TemplateEditorModal extends Modal {
	private editor?: TemplateEditor;
	constructor(app: App, private plugin: XClipperPlugin) { super(app); this.setTitle("X Clipper template"); this.modalEl.classList.add("x-clipper-template-modal"); }
	onOpen(): void { this.editor = new TemplateEditor(this.app, this.plugin, this.contentEl, () => this.close()); this.editor.load(); }
	onClose(): void { this.editor?.unload(); }
}
