export const X_ICON_ID = "x-logo";
export const X_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="currentColor"><path d="M58.17 43.09 79.7 18h-5.1L55.9 40.08 41.82 18H24l22.58 32.87L24 76.84h5.1l19.74-22.95L63.18 76.84H81L58.17 43.09ZM51.38 51.57l-2.29-3.27L31.34 21.5h7.83l14.69 21.01 2.29 3.27 19.09 27.31h-7.83L51.38 51.57Z"/></svg>`;

// Only the post itself, laid out like on X. Technical and filterable data is in
// the frontmatter (Obsidian's Properties), and the file name serves as the title.
export const DEFAULT_NOTE_TEMPLATE = `[if article_cover][article_cover]

[/if][if article_title]# [article_title]

[/if][author_header][if reply_line]

[reply_line][/if][if post_text]

[post_text][/if][if media]

[media][/if][if poll_block]

[poll_block][/if][if quote_block]

[quote_block][/if][if community_note_block]

[community_note_block][/if][if thread]

[thread][/if]`;

export const DEFAULT_FRONTMATTER_TEMPLATE = `tags: "[tags]"
type: "[post_type]"
author_handle: "[author_screen_name]"
author_url: "[author_url]"
post_url: "[post_url]"
date_posted: "[date_posted]"
date_saved: "[date_saved]"
translated_from: "[translation_source_lang]"
translated_to: "[translation_lang]"
image_count: "[image_count]"
video_count: "[video_count]"
thread_count: "[thread_count]"
quoted_post_url: "[quote_url]"
reply_to: "[reply_to_url]"
cover: "[cover]"`;
// Text that the plugin writes around template variables. Formats accept [variable]
// placeholders; empty line labels drop the "**Label:**" prefix.
export interface NoteLabels {
	title: string;
	articleTitle: string;
	fileName: string;
	articleFileName: string;
	author: string;
	original: string;
	originalLink: string;
	saved: string;
	image: string;
	video: string;
	downloadFailed: string;
	mediaExcluded: string;
	posted: string;
	replyingTo: string;
	quoteLink: string;
	communityNote: string;
	stats: string;
	poll: string;
	pollVotes: string;
	translatedTab: string;
	originalTab: string;
}
export const DEFAULT_LABELS: NoteLabels = {
	title: "Post by [author_name]", articleTitle: "[article_title]", fileName: "[post_text:80]", articleFileName: "[article_title]",
	author: "Author", original: "Original Tweet", originalLink: "View on X", saved: "Saved",
	image: "Image", video: "Video", downloadFailed: "download failed", mediaExcluded: "excluded from downloads",
	posted: "Posted", replyingTo: "Replying to", quoteLink: "View post", communityNote: "Community note",
	stats: "[likes] likes · [reposts] reposts · [replies] replies · [views] views",
	poll: "Poll", pollVotes: "votes",
	translatedTab: "Translated from [source_language]", originalTab: "Original",
};
// Labels that must never be empty, because they name the note or a link.
const REQUIRED_LABELS: ReadonlyArray<keyof NoteLabels> = ["title", "articleTitle", "fileName", "articleFileName", "originalLink", "image", "video", "communityNote", "translatedTab", "originalTab"];
export function normalizeLabels(value: unknown): NoteLabels {
	const raw = record(value);
	const labels = { ...DEFAULT_LABELS };
	for (const key of Object.keys(DEFAULT_LABELS) as Array<keyof NoteLabels>) {
		const item = raw[key];
		if (typeof item === "string" && (item.trim() || !REQUIRED_LABELS.includes(key))) labels[key] = item.replace(/[\r\n]+/g, " ");
	}
	return labels;
}

export interface TagHistoryEntry { manual: string[]; auto: string[]; all: string[]; }
export type SkippedMediaMode = "omit" | "links" | "remote";
export interface XClipperSettings {
	settingsVersion: number;
	postsFolder: string;
	copyPathToClipboard: boolean;
	openAfterSave: boolean;
	clipThreads: boolean;
	// A post from an obsidian://x-clipper link (a share shortcut) opens the clip dialog first.
	askTagsOnShare: boolean;
	recentTagHistory: TagHistoryEntry[];
	lastManualTags: string[];
	downloadImages: boolean;
	downloadVideos: boolean;
	// A post sharing a link, with no image or video, gets the link's preview image as its cover.
	linkCovers: boolean;
	skippedMediaMode: SkippedMediaMode;
	templateMode: "default" | "custom";
	noteTemplate: string;
	frontmatterTemplate: string;
	dateFormat: string;
	labels: NoteLabels;
	expandShortLinks: "ask" | "always" | "never";
	saveQuotedPosts: boolean;
	tagsFromHashtags: boolean;
	// X's translation of posts in another language, in a tab next to the original.
	translatePosts: boolean;
	// Language code ("fr", "zh-tw"); empty: Obsidian's language.
	translationLanguage: string;
	// Default of the clip dialog's toggle: the translation's tab comes first.
	translationFirst: boolean;
}
export const DEFAULT_DATE_FORMAT = "YYYY-MM-DD HH:mm";
export const DEFAULT_SETTINGS: XClipperSettings = {
	settingsVersion: 1, postsFolder: "Saved/X", copyPathToClipboard: true, openAfterSave: true, clipThreads: true, askTagsOnShare: true,
	recentTagHistory: [], lastManualTags: [], downloadImages: true, downloadVideos: true, linkCovers: true,
	skippedMediaMode: "links", templateMode: "default", noteTemplate: DEFAULT_NOTE_TEMPLATE,
	frontmatterTemplate: DEFAULT_FRONTMATTER_TEMPLATE, dateFormat: DEFAULT_DATE_FORMAT,
	labels: { ...DEFAULT_LABELS }, expandShortLinks: "ask", saveQuotedPosts: true, tagsFromHashtags: false,
	translatePosts: true, translationLanguage: "", translationFirst: true,
};
export function record(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function strings(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
export function stripControlCharacters(value: string): string {
	return [...value].filter((character) => character.charCodeAt(0) >= 0x20).join("");
}
export function normalizeFolder(value: string): string {
	const input = value.trim().replace(/\\/g, "/");
	if (input.startsWith("/")) throw new Error("Use a vault-relative folder, or leave it empty for the vault root.");
	const folder = input.replace(/\/+$/, "");
	if (!folder) return "";
	if (folder.split("/").some((part) => !part || part === "." || part === ".." || stripControlCharacters(part) !== part || /[<>:"|?*#[\]^]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
		throw new Error("Use a vault-relative folder without invalid characters or '..'.");
	}
	return folder;
}
export function normalizeTags(values: string[]): string[] {
	const unique = new Map<string, string>();
	for (const value of values) {
		const clean = value.replace(/^[#\uff03]/, "");
		if (clean && !unique.has(clean.toLowerCase())) unique.set(clean.toLowerCase(), clean);
	}
	return [...unique.values()];
}
export function isValidTag(tag: string): boolean {
	return /^[\p{L}\p{N}\p{M}\p{Extended_Pictographic}_/\-\u200D]+$/u.test(tag) && /[^\p{N}]/u.test(tag) && !tag.startsWith("/") && !tag.endsWith("/") && !tag.includes("//");
}
export function parseManualTags(input: string): string[] {
	const tags = normalizeTags(input.trim().split(/\s+/).filter(Boolean));
	const invalid = tags.filter((tag) => !isValidTag(tag));
	if (invalid.length) throw new Error(`Invalid tag(s): ${invalid.join(", ")}`);
	return tags;
}
// The post's hashtags as tags, unless turned off in the settings.
export function postTags(text: string, settings: Pick<XClipperSettings, "tagsFromHashtags">): string[] {
	return settings.tagsFromHashtags ? extractTags(text) : [];
}
export function extractTags(text: string): string[] {
	return normalizeTags(text.match(/[#\uff03][\p{L}\p{N}\p{M}\p{Extended_Pictographic}_/\-\u200D]+/gu) || []).filter(isValidTag);
}
export function normalizeSettings(value: unknown): XClipperSettings {
	const raw = record(value);
	const history = Array.isArray(raw.recentTagHistory) ? raw.recentTagHistory.map((item) => {
		const entry = record(item);
		return { manual: strings(entry.manual), auto: strings(entry.auto), all: strings(entry.all) };
	}) : [];
	let folder = DEFAULT_SETTINGS.postsFolder;
	try { if (typeof raw.postsFolder === "string") folder = normalizeFolder(raw.postsFolder); } catch { /* Keep the safe default. */ }
	const bool = (key: string, fallback: boolean): boolean => {
		const value = raw[key];
		return typeof value === "boolean" ? value : fallback;
	};
	return {
		...raw, settingsVersion: 1, postsFolder: folder,
		copyPathToClipboard: bool("copyPathToClipboard", true), openAfterSave: bool("openAfterSave", true), clipThreads: bool("clipThreads", true), askTagsOnShare: bool("askTagsOnShare", true), recentTagHistory: history,
		lastManualTags: normalizeTags(strings(raw.lastManualTags)).filter(isValidTag),
		downloadImages: bool("downloadImages", true), downloadVideos: bool("downloadVideos", true), linkCovers: bool("linkCovers", true),
		skippedMediaMode: ["omit", "links", "remote"].includes(String(raw.skippedMediaMode)) ? raw.skippedMediaMode as SkippedMediaMode : "links",
		templateMode: raw.templateMode === "custom" ? "custom" : "default",
		noteTemplate: typeof raw.noteTemplate === "string" ? raw.noteTemplate : DEFAULT_NOTE_TEMPLATE,
		frontmatterTemplate: typeof raw.frontmatterTemplate === "string" ? raw.frontmatterTemplate : DEFAULT_FRONTMATTER_TEMPLATE,
		dateFormat: typeof raw.dateFormat === "string" && raw.dateFormat.trim() ? raw.dateFormat : DEFAULT_DATE_FORMAT,
		labels: normalizeLabels(raw.labels),
		expandShortLinks: raw.expandShortLinks === "always" || raw.expandShortLinks === "never" ? raw.expandShortLinks : "ask",
		translatePosts: bool("translatePosts", true), translationLanguage: typeof raw.translationLanguage === "string" ? raw.translationLanguage.trim() : "", translationFirst: bool("translationFirst", true),
		saveQuotedPosts: bool("saveQuotedPosts", true),
		tagsFromHashtags: bool("tagsFromHashtags", false),
	};
}

// Quoted posts get their own notes (and attachments) here, apart from clipped posts.
export const QUOTED_FOLDER = "quoted";
export function quotedFolder(postsFolder: string): string {
	return postsFolder ? `${postsFolder}/${QUOTED_FOLDER}` : QUOTED_FOLDER;
}
