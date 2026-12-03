export const X_ICON_ID = "x-logo";
export const X_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="currentColor"><path d="M58.17 43.09 79.7 18h-5.1L55.9 40.08 41.82 18H24l22.58 32.87L24 76.84h5.1l19.74-22.95L63.18 76.84H81L58.17 43.09ZM51.38 51.57l-2.29-3.27L31.34 21.5h7.83l14.69 21.01 2.29 3.27 19.09 27.31h-7.83L51.38 51.57Z"/></svg>`;

// Only the post itself, laid out like on X. Technical and filterable data is in
// the frontmatter (Obsidian's Properties), and the file name serves as the title.
export const DEFAULT_NOTE_TEMPLATE = `[author_header][if reply_line]

[reply_line][/if][if article_title]

# [article_title][/if][if post_text]

[post_text][/if][if media]

[media][/if][if poll_block]

[poll_block][/if][if quote_block]

[quote_block][/if][if community_note_block]

[community_note_block][/if]`;

// Default body of 1.1.x–1.2.x, kept to recognize templates saved from older defaults.
const V1_DEFAULT_NOTE_TEMPLATE = `# [title][if tags_inline]

[tags_inline][/if][if media]

[media][/if][if post_text]

[post_text][/if][if author_line]

[author_line][/if]

[original_line]

[saved_line]`;
const LEGACY_DEFAULT_NOTE_TEMPLATE = V1_DEFAULT_NOTE_TEMPLATE
	.replace(/\[if (\w+)\]/g, "{{#if $1}}")
	.replace(/\[\/if\]/g, "{{/if}}")
	.replace(/\[(\w+)\]/g, "{{$1}}");
const PREVIOUS_DEFAULT_NOTE_TEMPLATE = LEGACY_DEFAULT_NOTE_TEMPLATE + `{{#if properties}}

## Properties

{{properties}}{{/if}}`;

export const DEFAULT_FRONTMATTER_TEMPLATE = `tags: "[tags]"
type: "[post_type]"
author: "[author_name]"
author_handle: "[author_screen_name]"
author_url: "[author_url]"
post_url: "[post_url]"
quoted_post_url: "[quote_url]"
date_posted: "[date_posted]"
date_saved: "[date_saved]"
reply_to: "[reply_to_url]"
image_count: "[image_count]"
video_count: "[video_count]"`;
const V1_DEFAULT_FRONTMATTER_TEMPLATE = `author: "[author_name]"
author_url: "[author_url]"
post_url: "[post_url]"
date_saved: "[date_saved]"
tags: "[tags]"`;
const LEGACY_DEFAULT_FRONTMATTER_TEMPLATE = V1_DEFAULT_FRONTMATTER_TEMPLATE.replace(/\[(\w+)\]/g, "{{$1}}");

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
	posted: string;
	replyingTo: string;
	quoteLink: string;
	communityNote: string;
	stats: string;
	poll: string;
	pollVotes: string;
}
export const DEFAULT_LABELS: NoteLabels = {
	title: "Post by [author_name]", articleTitle: "[article_title]", fileName: "[post_text:64]", articleFileName: "[article_title]",
	author: "Author", original: "Original Tweet", originalLink: "View on X", saved: "Saved",
	image: "Image", video: "Video", downloadFailed: "download failed",
	posted: "Posted", replyingTo: "Replying to", quoteLink: "View post", communityNote: "Community note",
	stats: "[likes] likes · [reposts] reposts · [replies] replies · [views] views",
	poll: "Poll", pollVotes: "votes",
};
// Labels that must never be empty, because they name the note or a link.
const REQUIRED_LABELS: ReadonlyArray<keyof NoteLabels> = ["title", "articleTitle", "fileName", "articleFileName", "originalLink", "image", "video", "communityNote"];
// Before [name:N] existed, file names used a separate length setting (default 20).
const PREVIOUS_DEFAULT_FILE_NAMES = ["[author_name] - [post_text]", "[post_text:48]"];
export function normalizeLabels(value: unknown, legacyTextLength?: unknown): NoteLabels {
	const raw = record(value);
	const labels = { ...DEFAULT_LABELS };
	for (const key of Object.keys(DEFAULT_LABELS) as Array<keyof NoteLabels>) {
		const item = raw[key];
		if (typeof item === "string" && (item.trim() || !REQUIRED_LABELS.includes(key))) labels[key] = item.replace(/[\r\n]+/g, " ");
	}
	if (PREVIOUS_DEFAULT_FILE_NAMES.includes(labels.fileName)) labels.fileName = DEFAULT_LABELS.fileName;
	else if (typeof legacyTextLength === "number" && Number.isSafeInteger(legacyTextLength) && legacyTextLength > 0) {
		labels.fileName = labels.fileName.replace(/\[post_text\]/g, `[post_text:${Math.min(legacyTextLength, 200)}]`);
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
	recentTagHistory: TagHistoryEntry[];
	lastManualTags: string[];
	downloadImages: boolean;
	downloadVideos: boolean;
	skippedMediaMode: SkippedMediaMode;
	templateMode: "default" | "custom";
	noteTemplate: string;
	frontmatterTemplate: string;
	dateFormat: string;
	labels: NoteLabels;
	expandShortLinks: "ask" | "always" | "never";
	saveQuotedPosts: boolean;
	tagsFromHashtags: boolean;
}
export const DEFAULT_DATE_FORMAT = "YYYY-MM-DD HH:mm";
export const DEFAULT_SETTINGS: XClipperSettings = {
	settingsVersion: 2, postsFolder: "X_Posts", copyPathToClipboard: true, openAfterSave: false,
	recentTagHistory: [], lastManualTags: [], downloadImages: true, downloadVideos: true,
	skippedMediaMode: "links", templateMode: "default", noteTemplate: DEFAULT_NOTE_TEMPLATE,
	frontmatterTemplate: DEFAULT_FRONTMATTER_TEMPLATE, dateFormat: DEFAULT_DATE_FORMAT,
	labels: { ...DEFAULT_LABELS }, expandShortLinks: "ask", saveQuotedPosts: true, tagsFromHashtags: false,
};
export function record(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function strings(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
export function normalizeFolder(value: string): string {
	const input = value.trim().replace(/\\/g, "/");
	if (input.startsWith("/")) throw new Error("Use a vault-relative folder, or leave it empty for the vault root.");
	const folder = input.replace(/\/+$/, "");
	if (!folder) return "";
	if (folder.split("/").some((part) => !part || part === "." || part === ".." || /[<>:"|?*#\[\]^\u0000-\u001f]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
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
	return /^[\p{L}\p{N}\p{M}\p{Extended_Pictographic}_/\-\uFE0F\u200D]+$/u.test(tag) && /[^\p{N}]/u.test(tag) && !tag.startsWith("/") && !tag.endsWith("/") && !tag.includes("//");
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
	return normalizeTags(text.match(/[#\uff03][\p{L}\p{N}\p{M}\p{Extended_Pictographic}_/\-\uFE0F\u200D]+/gu) || []).filter(isValidTag);
}
export function normalizeSettings(value: unknown): XClipperSettings {
	const raw = record(value);
	const history = Array.isArray(raw.recentTagHistory) ? raw.recentTagHistory.map((item) => {
		if (Array.isArray(item)) { const tags = strings(item); return { manual: [...tags], auto: [], all: [...tags] }; }
		const entry = record(item);
		return { manual: strings(entry.manual), auto: strings(entry.auto), all: strings(entry.all) };
	}) : [];
	let folder = DEFAULT_SETTINGS.postsFolder;
	try { if (typeof raw.postsFolder === "string") folder = normalizeFolder(raw.postsFolder); } catch { /* Keep the safe default. */ }
	const bool = (key: string, fallback: boolean): boolean => typeof raw[key] === "boolean" ? raw[key] as boolean : fallback;
	const last = history[history.length - 1];
	return {
		// fileNameTextLength was replaced by [post_text:N] in the file name format.
		...Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "fileNameTextLength")), settingsVersion: 2, postsFolder: folder,
		copyPathToClipboard: bool("copyPathToClipboard", true), openAfterSave: bool("openAfterSave", false), recentTagHistory: history,
		lastManualTags: normalizeTags(Array.isArray(raw.lastManualTags) ? strings(raw.lastManualTags) : last?.manual || []).filter(isValidTag),
		downloadImages: bool("downloadImages", true), downloadVideos: bool("downloadVideos", true),
		skippedMediaMode: ["omit", "links", "remote"].includes(String(raw.skippedMediaMode)) ? raw.skippedMediaMode as SkippedMediaMode : "links",
		templateMode: raw.templateMode === "custom" ? "custom" : "default",
		noteTemplate: typeof raw.noteTemplate === "string" && ![LEGACY_DEFAULT_NOTE_TEMPLATE, PREVIOUS_DEFAULT_NOTE_TEMPLATE].includes(raw.noteTemplate) ? raw.noteTemplate : DEFAULT_NOTE_TEMPLATE,
		frontmatterTemplate: typeof raw.frontmatterTemplate === "string" && raw.frontmatterTemplate !== LEGACY_DEFAULT_FRONTMATTER_TEMPLATE ? raw.frontmatterTemplate : DEFAULT_FRONTMATTER_TEMPLATE,
		dateFormat: typeof raw.dateFormat === "string" && raw.dateFormat.trim() ? raw.dateFormat : DEFAULT_DATE_FORMAT,
		labels: normalizeLabels(raw.labels, raw.fileNameTextLength),
		expandShortLinks: raw.expandShortLinks === "always" || raw.expandShortLinks === "never" ? raw.expandShortLinks : "ask",
		saveQuotedPosts: bool("saveQuotedPosts", true),
		// Off by default since settings version 2; earlier saves stored the old default.
		tagsFromHashtags: raw.settingsVersion === 2 && bool("tagsFromHashtags", false),
	};
}

// Quoted posts get their own notes (and attachments) here, apart from clipped posts.
export const QUOTED_FOLDER = "quoted";
export function quotedFolder(postsFolder: string): string {
	return postsFolder ? `${postsFolder}/${QUOTED_FOLDER}` : QUOTED_FOLDER;
}
