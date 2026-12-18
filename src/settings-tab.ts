import { App, Notice, PluginSettingTab, Setting, moment } from "obsidian";
import type { SettingDefinitionItem } from "obsidian";
import type XClipperPlugin from "./main";
import { DEFAULT_DATE_FORMAT, DEFAULT_SETTINGS, normalizeFolder } from "./constants";
import { FolderSuggest } from "./value-suggest";
import { formatSavedDate, languageName } from "./note-template";
import { errorMessage } from "./types";

// The languages offered for translations (codes FxTwitter takes).
const TRANSLATION_LANGUAGES = ["en", "fr", "es", "de", "it", "pt", "nl", "sv", "pl", "uk", "ru", "tr", "ar", "hi", "id", "ja", "ko", "zh-cn", "zh-tw"];

// One setting: its name and description (also used by Obsidian's settings
// search), and how to draw its control.
type Row = { name: string; desc?: string; render: (setting: Setting) => void };
type Section = { heading?: string; items: Row[] };
type ToggleKey = "copyPathToClipboard" | "openAfterSave" | "clipThreads" | "askTagsOnShare" | "downloadImages" | "downloadVideos" | "linkCovers" | "tagsFromHashtags" | "translatePosts" | "translationFirst" | "saveQuotedPosts";

export class XClipperSettingTab extends PluginSettingTab {
	constructor(app: App, public plugin: XClipperPlugin) { super(app, plugin); }

	private async persist(): Promise<void> {
		try { await this.plugin.saveSettings(); }
		catch (error) { new Notice(`Could not save settings: ${errorMessage(error)}`); }
	}

	private toggle(key: ToggleKey, name: string, desc?: string): Row {
		return {
			name, ...(desc ? { desc } : {}),
			render: (setting) => {
				setting.addToggle((toggle) => toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
					this.plugin.settings[key] = value;
					await this.persist();
				}));
			},
		};
	}

	// The definitions contain only data and deferred render callbacks. Building
	// the search index must not create controls, save settings or open windows.
	private sections(): Section[] {
		const dateDesc = "Moment.js format used for the saved and posted dates ([saved_display], [posted_display], Saved and Posted lines).";
		return [
			{
				items: [
					{
						name: "Posts folder", desc: "Vault-relative folder, subfolders separated by /, e.g. Saved/X. Missing folders are created. Leave empty to save in the vault root.",
						render: (setting) => {
							let folder = this.plugin.settings.postsFolder;
							setting.addText((text) => {
								const save = (): void => {
									try {
										const normalized = normalizeFolder(folder);
										if (normalized !== this.plugin.settings.postsFolder) { this.plugin.settings.postsFolder = normalized; void this.persist(); }
									} catch (error) { new Notice(errorMessage(error)); text.setValue(this.plugin.settings.postsFolder); }
								};
								text.setValue(folder).setPlaceholder(DEFAULT_SETTINGS.postsFolder).onChange((value) => { folder = value; });
								text.inputEl.addEventListener("blur", save);
								new FolderSuggest(this.app, text.inputEl, (value) => { folder = value; save(); });
							});
						},
					},
					this.toggle("copyPathToClipboard", "Copy note link to clipboard"),
					this.toggle("openAfterSave", "Open saved note after saving"),
					this.toggle("clipThreads", "Clip whole threads", "Default for the clip dialog's thread toggle. When on, a post that is part of its author's thread is saved with the whole thread in one note, from any of its posts."),
					this.toggle("askTagsOnShare", "Ask for tags when sharing", "When a post arrives from an obsidian://x-clipper link, such as a share shortcut, open the clip dialog with it so you can add tags. When off, the post is saved right away."),
				],
			},
			{
				heading: "Media",
				items: [
					this.toggle("downloadImages", "Download images"),
					this.toggle("downloadVideos", "Download videos"),
					this.toggle("linkCovers", "Link previews as covers", "When a post shares a link and has no image or video, its cover is the link's preview image. If X gives none, the linked page is read to find it."),
					{
						name: "Media when downloading is disabled", desc: "Links avoid automatic media requests. Remote mode embeds images; videos remain links. Remote URLs may stop working. Synced settings can affect other devices.",
						render: (setting) => {
							setting.addDropdown((dropdown) => dropdown
								.addOption("links", "Keep URL links").addOption("omit", "Omit media").addOption("remote", "Remote images / video links")
								.setValue(this.plugin.settings.skippedMediaMode).onChange(async (value) => {
									this.plugin.settings.skippedMediaMode = value === "omit" || value === "remote" ? value : "links";
									await this.persist();
								}));
						},
					},
				],
			},
			{
				heading: "Tags",
				items: [this.toggle("tagsFromHashtags", "Tags from hashtags", "Add the post's hashtags to the note's tags. Off by default: hashtags stay in the text only. Tags you type when clipping are always added.")],
			},
			{
				heading: "Translations",
				items: [
					this.toggle("translatePosts", "Translate posts", "For a post in another language, also save X's translation: the note shows both in tabs, and is named after the language shown first."),
					{
						name: "Translation language",
						render: (setting) => {
							const current = this.plugin.settings.translationLanguage;
							setting.addDropdown((dropdown) => {
								dropdown.addOption("", `Obsidian's language (${languageName(moment.locale()) || moment.locale()})`);
								const codes = TRANSLATION_LANGUAGES.includes(current) || !current ? TRANSLATION_LANGUAGES : [current, ...TRANSLATION_LANGUAGES];
								for (const code of codes) dropdown.addOption(code, languageName(code) || code);
								dropdown.setValue(current).onChange(async (value) => {
									this.plugin.settings.translationLanguage = value;
									await this.persist();
								});
							});
						},
					},
					this.toggle("translationFirst", "Translation first", "Default for the clip dialog's toggle: the translation's tab comes first, else the original's."),
				],
			},
			{
				heading: "Quotes and links",
				items: [
					this.toggle("saveQuotedPosts", "Save quoted posts as notes", "A quoted post gets its own note in the \"quoted\" subfolder (media in \"quoted/attachments\"), embedded in the clipped note. When off, the quote is kept inside the note."),
					{
						name: "Expand remaining t.co links", desc: "Links in posts are already saved as full URLs. Occasionally a few stay shortened as t.co links, for example at the end of long posts fetched from the backup source. This chooses what happens then: ask each time, always look up their full URLs, or keep them. Each lookup sends one request to t.co, X's link shortener.",
						render: (setting) => {
							setting.addDropdown((dropdown) => dropdown
								.addOption("ask", "Ask each time").addOption("always", "Always").addOption("never", "Never")
								.setValue(this.plugin.settings.expandShortLinks).onChange(async (value) => {
									this.plugin.settings.expandShortLinks = value === "always" || value === "never" ? value : "ask";
									await this.persist();
								}));
						},
					},
				],
			},
			{
				heading: "Templates",
				items: [
					{
						name: "Saved date format", desc: dateDesc,
						render: (setting) => {
							const describe = (format: string): void => { setting.setDesc(`${dateDesc} Preview: ${formatSavedDate(new Date(), format)}`); };
							describe(this.plugin.settings.dateFormat);
							setting.addText((text) => text.setPlaceholder(DEFAULT_DATE_FORMAT).setValue(this.plugin.settings.dateFormat).onChange(async (value) => {
								this.plugin.settings.dateFormat = value.trim() ? value : DEFAULT_DATE_FORMAT;
								describe(this.plugin.settings.dateFormat);
								await this.persist();
							}));
						},
					},
					{
						name: "Note template", desc: "Open the two-pane editor to edit Markdown and YAML with a live preview. Desktop opens a separate window; mobile uses a full-size dialog. Frontmatter remains at the top of the note.",
						render: (setting) => {
							setting.addButton((button) => button.setButtonText("Open template editor").setCta().onClick(() => { void this.plugin.openTemplateEditor(); }));
						},
					},
				],
			},
		];
	}

	// Obsidian 1.13.0+ renders these (and finds them in its settings search).
	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.sections().map((section) => ({ type: "group", ...(section.heading ? { heading: section.heading } : {}), items: section.items }));
	}

	// Earlier versions use display(), with the same settings.
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		for (const section of this.sections()) {
			if (section.heading) new Setting(containerEl).setName(section.heading).setHeading();
			for (const row of section.items) {
				const setting = new Setting(containerEl).setName(row.name);
				if (row.desc) setting.setDesc(row.desc);
				row.render(setting);
			}
		}
	}
}
