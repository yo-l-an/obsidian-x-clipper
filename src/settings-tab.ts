import { App, Notice, PluginSettingTab, Setting, moment } from "obsidian";
import type XClipperPlugin from "./main";
import { DEFAULT_DATE_FORMAT, DEFAULT_SETTINGS, normalizeFolder } from "./constants";
import { FolderSuggest } from "./folder-suggest";
import { formatSavedDate, languageName } from "./note-template";
import type { SkippedMediaMode } from "./constants";
import { errorMessage } from "./types";

// The languages offered for translations (codes FxTwitter takes).
const TRANSLATION_LANGUAGES = ["en", "fr", "es", "de", "it", "pt", "nl", "sv", "pl", "uk", "ru", "tr", "ar", "hi", "id", "ja", "ko", "zh-cn", "zh-tw"];

export class XClipperSettingTab extends PluginSettingTab {
	constructor(app: App, public plugin: XClipperPlugin) { super(app, plugin); }

	private async persist(): Promise<void> {
		try { await this.plugin.saveSettings(); }
		catch (error) { new Notice(`Could not save settings: ${errorMessage(error)}`); }
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		let folder = this.plugin.settings.postsFolder;
		new Setting(containerEl).setName("Posts folder").setDesc("Vault-relative folder, subfolders separated by /, e.g. Saved/X. Missing folders are created. Leave empty to save in the vault root.").addText((text) => {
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
		const toggles = (items: ReadonlyArray<readonly ["copyPathToClipboard" | "openAfterSave" | "downloadImages" | "downloadVideos", string]>): void => {
			for (const [key, name] of items) {
				new Setting(containerEl).setName(name).addToggle((toggle) => toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
					this.plugin.settings[key] = value;
					await this.persist();
				}));
			}
		};
		toggles([["copyPathToClipboard", "Copy note link to clipboard"], ["openAfterSave", "Open saved note after saving"]]);
		new Setting(containerEl).setName("Clip whole threads").setDesc("Default for the clip dialog's thread toggle. When on, a post that is part of its author's thread is saved with the whole thread in one note, from any of its posts.").addToggle((toggle) => toggle.setValue(this.plugin.settings.clipThreads).onChange(async (value) => {
			this.plugin.settings.clipThreads = value;
			await this.persist();
		}));
		new Setting(containerEl).setName("Ask for tags when sharing").setDesc("When a post arrives from an obsidian://x-clipper link, such as a share shortcut, open the clip dialog with it so you can add tags. When off, the post is saved right away.").addToggle((toggle) => toggle.setValue(this.plugin.settings.askTagsOnShare).onChange(async (value) => {
			this.plugin.settings.askTagsOnShare = value;
			await this.persist();
		}));

		new Setting(containerEl).setName("Media").setHeading();
		toggles([["downloadImages", "Download images"], ["downloadVideos", "Download videos"]]);
		new Setting(containerEl).setName("Link previews as covers").setDesc("When a post shares a link and has no image or video, its cover is the link's preview image. If X gives none, the linked page is read to find it.").addToggle((toggle) => toggle.setValue(this.plugin.settings.linkCovers).onChange(async (value) => {
			this.plugin.settings.linkCovers = value;
			await this.persist();
		}));
		new Setting(containerEl).setName("Media when downloading is disabled").setDesc("Links avoid automatic media requests. Remote mode embeds images; videos remain links. Remote URLs may stop working. Synced settings can affect other devices.").addDropdown((dropdown) => dropdown
			.addOption("links", "Keep URL links").addOption("omit", "Omit media").addOption("remote", "Remote images / video links")
			.setValue(this.plugin.settings.skippedMediaMode).onChange(async (value) => {
				this.plugin.settings.skippedMediaMode = value as SkippedMediaMode;
				await this.persist();
			}));

		new Setting(containerEl).setName("Tags").setHeading();
		new Setting(containerEl).setName("Tags from hashtags").setDesc("Add the post's hashtags to the note's tags. Off by default: hashtags stay in the text only. Tags you type when clipping are always added.").addToggle((toggle) => toggle.setValue(this.plugin.settings.tagsFromHashtags).onChange(async (value) => {
			this.plugin.settings.tagsFromHashtags = value;
			await this.persist();
		}));

		new Setting(containerEl).setName("Translations").setHeading();
		new Setting(containerEl).setName("Translate posts").setDesc("For a post in another language, also save X's translation: the note shows both in tabs, and is named after the language shown first.").addToggle((toggle) => toggle.setValue(this.plugin.settings.translatePosts).onChange(async (value) => {
			this.plugin.settings.translatePosts = value;
			await this.persist();
		}));
		{
			const current = this.plugin.settings.translationLanguage;
			new Setting(containerEl).setName("Translation language").addDropdown((dropdown) => {
				dropdown.addOption("", `Obsidian's language (${languageName(moment.locale()) || moment.locale()})`);
				const codes = TRANSLATION_LANGUAGES.includes(current) || !current ? TRANSLATION_LANGUAGES : [current, ...TRANSLATION_LANGUAGES];
				for (const code of codes) dropdown.addOption(code, languageName(code) || code);
				dropdown.setValue(current).onChange(async (value) => {
					this.plugin.settings.translationLanguage = value;
					await this.persist();
				});
			});
			new Setting(containerEl).setName("Translation first").setDesc("Default for the clip dialog's toggle: the translation's tab comes first, else the original's.").addToggle((toggle) => toggle.setValue(this.plugin.settings.translationFirst).onChange(async (value) => {
				this.plugin.settings.translationFirst = value;
				await this.persist();
			}));
		}

		new Setting(containerEl).setName("Quotes and links").setHeading();
		new Setting(containerEl).setName("Save quoted posts as notes").setDesc("A quoted post gets its own note in the \"quoted\" subfolder (media in \"quoted/attachments\"), embedded in the clipped note. When off, the quote is kept inside the note.").addToggle((toggle) => toggle.setValue(this.plugin.settings.saveQuotedPosts).onChange(async (value) => {
			this.plugin.settings.saveQuotedPosts = value;
			await this.persist();
		}));
		new Setting(containerEl).setName("Expand remaining t.co links").setDesc("Links in posts are already saved as full URLs. Occasionally a few stay shortened as t.co links, for example at the end of long posts fetched from the backup source. This chooses what happens then: ask each time, always look up their full URLs, or keep them. Each lookup sends one request to t.co, X's link shortener.").addDropdown((dropdown) => dropdown
			.addOption("ask", "Ask each time").addOption("always", "Always").addOption("never", "Never")
			.setValue(this.plugin.settings.expandShortLinks).onChange(async (value) => {
				this.plugin.settings.expandShortLinks = value === "always" || value === "never" ? value : "ask";
				await this.persist();
			}));

		new Setting(containerEl).setName("Templates").setHeading();
		const dateSetting = new Setting(containerEl).setName("Saved date format");
		const describeDate = (format: string): void => { dateSetting.setDesc(`Moment.js format used for the saved and posted dates ([saved_display], [posted_display], Saved and Posted lines). Preview: ${formatSavedDate(new Date(), format)}`); };
		describeDate(this.plugin.settings.dateFormat);
		dateSetting.addText((text) => text.setPlaceholder(DEFAULT_DATE_FORMAT).setValue(this.plugin.settings.dateFormat).onChange(async (value) => {
			this.plugin.settings.dateFormat = value.trim() ? value : DEFAULT_DATE_FORMAT;
			describeDate(this.plugin.settings.dateFormat);
			await this.persist();
		}));
		new Setting(containerEl).setName("Note template").setDesc("Open the two-pane editor to edit Markdown and YAML with a live preview. Desktop opens a separate window; mobile uses a full-size dialog. Frontmatter remains at the top of the note.").addButton((button) => button.setButtonText("Open template editor").setCta().onClick(() => this.plugin.openTemplateEditor()));
	}
}
