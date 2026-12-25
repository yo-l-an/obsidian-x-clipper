import { moment, parseYaml, stringifyYaml } from "obsidian";
import { DEFAULT_DATE_FORMAT, DEFAULT_LABELS, DEFAULT_FRONTMATTER_TEMPLATE, DEFAULT_NOTE_TEMPLATE, normalizeTags, record, isValidTag } from "./constants";
import type { XClipperSettings } from "./constants";
import { mediaUrl } from "./media";
import { INLINE_MEDIA_MARKER } from "./article";
import { profileUrl } from "./post-source";
import { noteError } from "./errors";
import { EXCLUDED_MEDIA_PROPERTY } from "./excluded-media";
import { PENDING_OPTIONS_PROPERTY, PENDING_PROPERTY } from "./update-filter";
import type { MediaResult, NoteData, PostData, SourceMedia, ThreadPost } from "./types";
import { isMediaVariable, mediaDisplayWidth, parseMediaSizeOptions } from "./media-size";
import type { MediaSizeOptions } from "./media-size";

export const DATA_VARIABLES = [
	"title", "article_title", "post_id", "post_url", "author_name", "author_screen_name", "author_url", "post_text",
	"tags", "manual_tags", "auto_tags", "image_urls", "video_urls", "image_paths", "video_paths",
	"image_count", "video_count", "downloaded_media_count", "date_saved", "saved_display", "post_type",
	"date_posted", "posted_display", "likes", "reposts", "replies", "quotes", "bookmarks", "views", "lang",
	"reply_to", "reply_to_url", "quote_url", "quote_author_name", "quote_author_screen_name", "quote_author_avatar_url", "quote_text", "quote_note", "community_note", "cover", "thread_count",
	"author_avatar_url", "author_description", "author_followers", "author_id", "translated_text", "translation_lang", "translation_source_lang",
] as const;
export const DISPLAY_VARIABLES = ["tags_inline", "media", "images", "videos", "image_links", "video_links", "author_line", "original_line", "saved_line", "properties",
	"posted_line", "reply_line", "quote_block", "community_note_block", "stats_line", "poll_block", "author_avatar", "author_header", "article_cover", "thread"] as const;
const knownVariables = new Set<string>([...DATA_VARIABLES, ...DISPLAY_VARIABLES]);

export type VariableName = typeof DATA_VARIABLES[number] | typeof DISPLAY_VARIABLES[number];
// Reference shown in the template editor's variable picker, grouped by topic.
export const VARIABLE_GROUPS: ReadonlyArray<{ name: string; variables: ReadonlyArray<[VariableName, string]> }> = [
	{ name: "Post", variables: [
		["title", "Note title (Title / Article title format)"], ["post_text", "Post text, or the full X Article as Markdown"],
		["article_title", "X Article headline; empty for regular posts"], ["post_type", "\"article\" for X Articles, otherwise \"post\""], ["post_url", "Link to the post"], ["post_id", "Post ID"], ["lang", "Language code, e.g. en"],
		["translated_text", "X's translation of the post (Translations setting); empty when there is none. With a translation, [post_text] shows both in tabs"], ["translation_lang", "Language of the translation, e.g. fr"], ["translation_source_lang", "Language of the translated post, as X detected it, e.g. es"],
	] },
	{ name: "Author", variables: [
		["author_name", "Display name"], ["author_screen_name", "Handle without @"], ["author_url", "Profile link"],
		["author_description", "Profile bio"], ["author_followers", "Follower count"], ["author_avatar_url", "Profile picture URL"], ["author_id", "Numeric user ID (does not change when the handle does)"],
		["author_avatar", "Profile picture, shown from X (not downloaded)"], ["author_header", "Profile picture, name and @handle, like on X"],
	] },
	{ name: "Dates", variables: [
		["date_posted", "When the post was published (date & time property)"], ["posted_display", "Publishing date in your date format"],
		["date_saved", "When you clipped it (date & time property)"], ["saved_display", "Clipping date in your date format"],
	] },
	{ name: "Engagement", variables: [
		["likes", "Likes"], ["reposts", "Reposts"], ["replies", "Replies"], ["quotes", "Quote posts"], ["bookmarks", "Bookmarks"], ["views", "Views"],
	] },
	{ name: "Replies, quotes and notes", variables: [
		["reply_to", "Handle of the replied-to author"], ["reply_to_url", "Link to the replied-to post"],
		["quote_url", "Link to the quoted post"], ["quote_author_name", "Quoted author's name"], ["quote_author_screen_name", "Quoted author's handle"], ["quote_author_avatar_url", "Quoted author's profile picture URL"], ["quote_note", "Link to the quoted post's own note"],
		["quote_text", "Quoted post text"], ["community_note", "Community note text"],
	] },
	{ name: "Tags", variables: [
		["tags", "All tags (list)"], ["manual_tags", "Tags you typed (list)"], ["auto_tags", "Hashtags found in the post (list)"], ["tags_inline", "All tags as #tag text"],
	] },
	{ name: "Media", variables: [
		["media", "Images and videos, in post order"], ["article_cover", "X Article cover image (otherwise part of [media])"], ["cover", "Cover image for the note: the article cover, else the first image, else the first video's thumbnail, else the link preview's image, else the quoted post's"], ["images", "Images only"], ["videos", "Videos only"],
		["image_links", "Image URL links"], ["video_links", "Video URL links"], ["image_urls", "Image URLs (list)"], ["video_urls", "Video URLs (list)"],
		["image_paths", "Downloaded image paths (list)"], ["video_paths", "Downloaded video paths (list)"],
		["image_count", "Number of images"], ["video_count", "Number of videos"], ["downloaded_media_count", "Files downloaded"],
	] },
	{ name: "Ready-made lines", variables: [
		["author_line", "**Author:** linked name"], ["posted_line", "**Posted:** date"], ["saved_line", "**Saved:** date"],
		["original_line", "**Original Tweet:** link"], ["reply_line", "**Replying to:** link"], ["quote_block", "Quoted post: its own note embedded, or an X-style card"],
		["community_note_block", "Community note callout"], ["thread", "The rest of the thread: each post's text, media, poll, quote and community note, separated by a dot"], ["thread_count", "Number of posts in the thread (empty for a single post)"], ["poll_block", "Poll options with results"], ["stats_line", "Engagement counts (Stats format)"], ["properties", "Table of the frontmatter values"],
	] },
];
export function isYamlVariable(name: string): boolean { return (DATA_VARIABLES as readonly string[]).includes(name); }
type Value = string | number | boolean | null | string[];
type Values = Map<string, Value>;
type Scalar = string | number | boolean | null;
type Property = Scalar | Scalar[];
type Properties = Record<string, Property>;
type Token = { kind: "text"; text: string } | { kind: "variable"; name: string; mediaSize?: MediaSizeOptions } | { kind: "if"; name: string; children: Token[] };

function variable(name: string, allowed: Set<string> = knownVariables): string {
	if (!allowed.has(name)) throw new Error(`Unknown or unavailable template variable: ${name}`);
	return name;
}

// Normalize the readable bracket syntax to the existing token grammar, before
// inserting any data. Unknown labels and Markdown/wiki links remain literal.
function normalizePlaceholders(source: string, markdown: boolean): string {
	let output = "";
	const references = new Set<string>();
	if (markdown) {
		const definitions = /^ {0,3}\[([^\]\n]+)\]:/gm;
		let match: RegExpExecArray | null;
		while ((match = definitions.exec(source)) !== null) references.add(match[1].trim().toLowerCase());
	}
	for (let index = 0; index < source.length;) {
		if (source.startsWith("\\[", index)) {
			const end = source.indexOf("]", index + 2);
			if (end !== -1) { output += source.slice(markdown ? index : index + 1, end + 1); index = end + 1; continue; }
		}
		if (source.startsWith("[[", index)) {
			const end = source.indexOf("]]", index + 2);
			if (end !== -1) { output += source.slice(index, end + 2); index = end + 2; continue; }
			output += source.slice(index);
			break;
		}
		if (source[index] === "[") {
			const end = source.indexOf("]", index + 1);
			if (end !== -1) {
				const name = source.slice(index + 1, end).trim();
				const nextEnd = source[end + 1] === "[" ? source.indexOf("]", end + 2) : -1;
				const nextName = nextEnd === -1 ? "" : source.slice(end + 2, nextEnd).trim();
				const nextToken = knownVariables.has(nextName) || isMediaVariable(nextName) || nextName === "/if" || nextName.startsWith("if ");
				const label = markdown && (source[end + 1] === "(" || (nextEnd !== -1 && !nextToken) || references.has(name.toLowerCase()));
				if (!name.includes("[") && !/[\r\n]/.test(name)) {
					let token: string | undefined;
					if (name.startsWith("if ")) token = `{{#if ${name.slice(3).trim()}}}`;
					else if (name === "/if") token = "{{/if}}";
					else if (!label && (knownVariables.has(name) || isMediaVariable(name))) token = `{{${name}}}`;
					if (token) { output += token; index = end + 1; continue; }
				}
			} else { output += source.slice(index); break; }
		}
		output += source[index++];
	}
	return output;
}

function parseBody(template: string): Token[] {
	if (template.length > 100000) throw new Error("Template is too large (maximum 100,000 characters).");
	if (/^\s*---(?:\r?\n|$)/.test(template)) throw new Error("Put frontmatter in the YAML editor, not at the start of the body.");
	template = normalizePlaceholders(template, true);
	const root: Token[] = [];
	let target = root;
	let condition: Token[] | undefined;
	const tokens = /\\\{\{|\{\{([\s\S]*?)\}\}/g;
	let offset = 0;
	let match: RegExpExecArray | null;
	const literal = (text: string): void => {
		if (text.includes("{{")) throw new Error("Unclosed template variable.");
		target.push({ kind: "text", text });
	};
	while ((match = tokens.exec(template)) !== null) {
		literal(template.slice(offset, match.index));
		offset = tokens.lastIndex;
		if (match[0] === "\\{{") { target.push({ kind: "text", text: "{{" }); continue; }
		const name = match[1].trim();
		if (name.startsWith("#if ")) {
			if (condition) throw new Error("Nested conditions are not supported.");
			const children: Token[] = [];
			root.push({ kind: "if", name: variable(name.slice(4).trim()), children });
			condition = children;
			target = children;
		} else if (name === "/if") {
			if (!condition) throw new Error("Unexpected closing condition ([/if] or {{/if}}).");
			condition = undefined;
			target = root;
		} else {
			const media = name.match(/^(media|images|videos)\s+(.+)$/);
			target.push(media
				? { kind: "variable", name: media[1], mediaSize: parseMediaSizeOptions(media[1], media[2]) }
				: { kind: "variable", name: variable(name) });
		}
	}
	literal(template.slice(offset));
	if (condition) throw new Error("Missing closing condition ([/if] or {{/if}}).");
	return root;
}

// Restrict frontmatter to flat Obsidian properties. This also makes duplicate keys
// detectable before host YAML parsers can silently replace them.
function checkYamlSource(source: string): void {
	const keys = new Set<string>();
	let blockScalar = false;
	for (const line of source.split(/\r?\n/)) {
		if (!line.trim() || /^\s*#/.test(line)) continue;
		if (!/^\s/.test(line)) {
			blockScalar = false;
			if (!line.startsWith("- ")) {
				const match = line.match(/^([\p{L}\p{N}_ -]+):(?:\s|$)/u);
				if (!match) throw new Error("Use plain property names and a single YAML mapping (without ---).");
				const key = match[1].trimEnd();
				if (keys.has(key)) throw new Error(`Duplicate frontmatter property: ${key}`);
				if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error(`Unsupported property name: ${key}`);
				keys.add(key);
				blockScalar = /:\s*[|>][-+]?\s*(?:#.*)?$/.test(line);
			}
		} else if (blockScalar) continue;
		let quote = "";
		for (let i = 0; i < line.length; i++) {
			const char = line[i];
			if (quote) {
				if (quote === '"' && char === "\\") { i++; continue; }
				if (char === quote) {
					if (quote === "'" && line[i + 1] === "'") i++;
					else quote = "";
				}
			} else if (char === '"' || char === "'") quote = char;
			else if (char === "#" && (i === 0 || /\s/.test(line[i - 1]))) break;
			else if (/[&*!]/.test(char) && (i === 0 || /[\s:[{,]/.test(line[i - 1]))) throw new Error("YAML anchors, aliases and explicit tags are not supported.");
		}
	}
}

function property(value: unknown): Property {
	const scalar = (item: unknown): Scalar => {
		if (item === null || typeof item === "string" || typeof item === "boolean") return item;
		if (typeof item === "number" && Number.isFinite(item)) return item;
		throw new Error("Frontmatter supports text, finite numbers, booleans, null and flat lists. Quote literal dates.");
	};
	return Array.isArray(value) ? value.map(scalar) : scalar(value);
}

function parseFrontmatter(source: string): Properties {
	if (!source.trim()) return Object.create(null) as Properties;
	if (source.length > 100000) throw new Error("Frontmatter template is too large.");
	checkYamlSource(source);
	const parsed: unknown = parseYaml(source);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Frontmatter must be a YAML mapping.");
	const result: Properties = Object.create(null) as Properties;
	const allowed = new Set<string>(DATA_VARIABLES);
	for (const [key, value] of Object.entries(record(parsed))) {
		const parsedValue = property(value);
		const normalize = (item: Scalar): Scalar => typeof item === "string" ? normalizePlaceholders(item, false) : item;
		const checked = Array.isArray(parsedValue) ? parsedValue.map(normalize) : normalize(parsedValue);
		for (const item of Array.isArray(checked) ? checked : [checked]) {
			if (typeof item !== "string") continue;
			let match: RegExpExecArray | null;
			const pattern = /\{\{([^{}]+)\}\}/g;
			while ((match = pattern.exec(item)) !== null) variable(match[1].trim(), allowed);
			if (item.replace(pattern, "").includes("{{")) throw new Error("Invalid frontmatter variable.");
		}
		result[key] = checked;
	}
	return result;
}

export interface CompiledTemplates { body: Token[]; frontmatter: Properties; }

// Frontmatter properties whose whole value is a date variable, e.g. date_saved: "[date_saved]".
export function dateProperties(compiled: CompiledTemplates): string[] {
	return Object.entries(compiled.frontmatter)
		.filter(([, value]) => typeof value === "string" && /^\{\{\s*date_(?:posted|saved)\s*\}\}$/.test(value))
		.map(([key]) => key);
}
export function compileTemplates(settings: XClipperSettings): CompiledTemplates {
	return {
		body: parseBody(settings.templateMode === "custom" ? settings.noteTemplate : DEFAULT_NOTE_TEMPLATE),
		frontmatter: parseFrontmatter(settings.templateMode === "custom" ? settings.frontmatterTemplate : DEFAULT_FRONTMATTER_TEMPLATE),
	};
}

export function escapeMarkdown(value: string): string {
	return value.replace(/([\\`*_[\]<>#!|~])/g, "\\$1");
}
function destination(url: string): string { return url.replace(/>/g, "%3E").replace(/</g, "%3C"); }
function link(label: string, url: string): string { return `[${escapeMarkdown(label)}](<${destination(url)}>)`; }
function mediaLink(item: MediaResult, settings: XClipperSettings): string {
	const labels = settings.labels || DEFAULT_LABELS;
	const failed = item.status === "failed" ? labels.downloadFailed.trim() ? ` (${labels.downloadFailed.trim()})` : "" : "";
	try { return link(`${item.kind === "image" ? labels.image : labels.video} ${item.index}${failed}`, mediaUrl(item.sourceUrl)); }
	catch { return ""; }
}
// "**Label:** value", or just the value when the label is empty.
function labeled(label: string, value: string): string {
	return label.trim() ? `**${escapeMarkdown(label.trim())}:** ${value}` : value;
}
// What stands in place of a media the user removed, e.g. "*Image 2 (excluded
// from downloads)*", a link to the media on X when its URL is known.
export function excludedMark(label: string, settings: Pick<XClipperSettings, "labels">, url?: string): string {
	const note = (settings.labels || DEFAULT_LABELS).mediaExcluded.trim();
	const text = `*${escapeMarkdown(`${label}${note ? ` (${note})` : ""}`)}*`;
	let target: string | undefined;
	try { target = url ? mediaUrl(url) : undefined; } catch { target = undefined; }
	return target ? `[${text}](<${destination(target)}>)` : text;
}
function renderMedia(item: MediaResult, settings: XClipperSettings, size?: MediaSizeOptions): string {
	if (item.excluded) return excludedMark(`${item.kind === "image" ? (settings.labels || DEFAULT_LABELS).image : (settings.labels || DEFAULT_LABELS).video} ${item.index}`, settings, item.sourceUrl);
	const width = size ? mediaDisplayWidth(item, size) : undefined;
	if (item.status === "downloaded" && item.localPath) return `![[${item.localPath}${width ? `|${width}` : ""}]]`;
	if (item.status === "failed") return mediaLink(item, settings);
	if (settings.skippedMediaMode === "omit") return "";
	const remote = mediaLink(item, settings);
	if (settings.skippedMediaMode === "remote" && item.kind === "image" && remote) {
		return `!${width ? remote.replace(/^\[([^\]]*)\]/, `[$1|${width}]`) : remote}`;
	}
	return remote;
}

// Like X: URLs and @mentions stay clickable, everything else is escaped so post
// text cannot create embeds, wiki links or HTML. Escaping inside a bare URL
// (e.g. "\_") would otherwise break the link.
export function formatPostText(text: string): string {
	const token = /https?:\/\/[^\s<>"]+|(^|[^\w@])@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/g;
	let output = "";
	let offset = 0;
	let match: RegExpExecArray | null;
	while ((match = token.exec(text)) !== null) {
		if (match[0].startsWith("http")) {
			const url = match[0].replace(/[)\].,;:!?'»]+$/, "");
			output += escapeMarkdown(text.slice(offset, match.index)) + `<${url}>`;
			offset = match.index + url.length;
			token.lastIndex = offset;
		} else {
			const start = match.index + match[1].length;
			output += escapeMarkdown(text.slice(offset, start)) + link(`@${match[2]}`, `https://x.com/${match[2]}`);
			offset = token.lastIndex;
		}
	}
	return output + escapeMarkdown(text.slice(offset));
}

// Shown remotely from X's image host; never downloaded.
function remoteAvatar(url: string | undefined, handle: string | undefined, size = 48): string {
	if (!url) return "";
	try { return `![${escapeMarkdown(handle || "avatar")}|${size}](<${destination(mediaUrl(url))}>)`; }
	catch { return ""; }
}

type Author = { name?: string; screenName?: string; url?: string };

// Picture and bold name on the first line, @handle underneath, as on X.
function authorLines(author: Author, avatar: string): string[] {
	const name = (author.name || "").replace(/[\r\n]+/g, " ");
	if (!name && !author.screenName) return [];
	const nameLink = author.url ? `**${link(name || `@${author.screenName}`, author.url)}**` : `**${escapeMarkdown(name || `@${author.screenName}`)}**`;
	const handle = author.screenName && name ? (author.url ? link(`@${author.screenName}`, author.url) : escapeMarkdown(`@${author.screenName}`)) : "";
	return [`${avatar ? `${avatar} ` : ""}${nameLink}${handle ? "  " : ""}`, ...(handle ? [handle] : [])];
}

// An "x-clipper-author" callout; the plugin's stylesheet lays it out like X (round
// picture, name, @handle underneath). Without the stylesheet it is a plain callout.
function authorCallout(lines: string[]): string[] {
	return lines.length ? ["> [!x-clipper-author]", ...lines.map((line) => `> ${line}`)] : [];
}

function renderAuthorHeader(post: PostData, avatar: string): string {
	return authorCallout(authorLines({ name: post.authorName, screenName: post.authorScreenName, url: post.authorUrl }, avatar)).join("\n");
}

// An "x-clipper-quote" callout styled like X's quote card: the "View post" link as its
// title, the quoted author (the same x-clipper-author callout, nested), then text and media.
function renderQuote(post: PostData, media: string[], labels: typeof DEFAULT_LABELS): string {
	const screenName = post.quoteAuthorScreenName;
	const profile = profileUrl(post.quoteAuthorId, screenName) || undefined;
	const avatar = remoteAvatar(post.quoteAuthorAvatarUrl, screenName, 40);
	const label = labels.quoteLink.trim() || DEFAULT_LABELS.quoteLink;
	const title = post.quoteUrl ? ` ${link(label, post.quoteUrl)}` : "";
	const header = authorCallout(authorLines({ name: post.quoteAuthorName, screenName, url: profile }, avatar));
	const content = [
		...(post.quoteArticleTitle ? [`**${escapeMarkdown(post.quoteArticleTitle)}**`] : []),
		...(post.quoteText ? formatPostText(post.quoteText).split(/\r?\n/) : []),
	];
	const lines = [...header, ...(header.length && content.length ? [""] : []), ...content, ...media.flatMap((item) => ["", ...item.split("\n")])];
	return [`> [!x-clipper-quote]${title}`, ...lines.map((line) => (line.trim() ? `> ${line}` : ">"))].join("\n");
}

function renderPoll(poll: NonNullable<PostData["poll"]>, labels: typeof DEFAULT_LABELS): string {
	const total = poll.totalVotes ?? poll.choices.reduce((sum, choice) => sum + (choice.votes ?? 0), 0);
	const heading = `**${escapeMarkdown(labels.poll.trim() || DEFAULT_LABELS.poll)}**${total ? ` · ${total.toLocaleString("en-US")} ${escapeMarkdown(labels.pollVotes)}`.trimEnd() : ""}`;
	const rows = poll.choices.map((choice) => {
		const percentage = choice.percentage ?? (total && choice.votes !== undefined ? choice.votes / total * 100 : undefined);
		return `- ${escapeMarkdown(choice.label)}${percentage !== undefined ? ` — ${Math.round(percentage * 10) / 10}%` : ""}`;
	});
	return [heading, ...rows].join("\n");
}

function frontmatterValues(template: Properties, values: Values): Properties {
	const result: Properties = Object.create(null) as Properties;
	const replace = (value: Scalar): Property | undefined => {
		if (typeof value !== "string") return value;
		const exact = value.match(/^\{\{\s*([a-z_]+)\s*\}\}$/);
		if (exact) {
			const item = values.get(exact[1]);
			return item === "" || item === null || item === undefined || (Array.isArray(item) && !item.length) ? undefined : item;
		}
		return value.replace(/\{\{([^{}]+)\}\}/g, (_match, name: string) => {
			const item = values.get(name.trim());
			if (Array.isArray(item)) throw new Error(`Use [${name.trim()}] as the entire value for a list.`);
			return item === null || item === undefined ? "" : String(item);
		});
	};
	for (const [key, value] of Object.entries(template)) {
		if (Array.isArray(value)) {
			const list: Scalar[] = [];
			for (const item of value) {
				const resolved = replace(item);
				if (Array.isArray(resolved)) throw new Error("Nested frontmatter lists are not supported.");
				if (resolved !== undefined) list.push(resolved);
			}
			result[key] = list;
		} else {
			const resolved = replace(value);
			if (resolved !== undefined) result[key] = resolved;
		}
	}
	if (result.tags !== undefined && (!Array.isArray(result.tags) || result.tags.some((tag) => typeof tag !== "string"))) throw new Error("The tags property must be a list of strings.");
	if (Array.isArray(result.tags)) {
		const tags = normalizeTags(result.tags as string[]);
		if (tags.some((tag) => !isValidTag(tag))) throw new Error("The tags property contains an invalid Obsidian tag.");
		result.tags = tags;
	}
	return result;
}

// Fill a one-line format such as "Post by [author_name]". Only known scalar data
// variables are replaced (lists are joined with spaces); other brackets stay literal.
// [name:48] keeps the first 48 characters and adds "…" only when text was cut.
export function fillFormat(format: string, values: ReadonlyMap<string, unknown>): string {
	return format.replace(/\[([a-z_]+)(?::(\d{1,3}))?\]/g, (match, name: string, limit?: string) => {
		if (!values.has(name)) return match;
		const value = values.get(name);
		const text = (Array.isArray(value) ? value.join(" ") : typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "").replace(/\s+/g, " ").trim();
		return limit ? truncate(text, Number(limit)) : text;
	}).replace(/\s+/g, " ").trim();
}

export function truncate(text: string, limit: number): string {
	const chars = [...text];
	if (chars.length <= limit) return text;
	return `${chars.slice(0, Math.max(0, limit)).join("").trimEnd()}…`;
}

// Post metadata variables; missing values are null so YAML omits them and [if] hides them.
function metadataValues(post: PostData, settings: XClipperSettings): Array<[string, Value]> {
	const optional = <T extends string | number>(value: T | undefined): T | null => value === undefined ? null : value;
	return [
		["date_posted", post.postedAt ? propertyDate(post.postedAt) : null],
		["posted_display", post.postedAt ? formatSavedDate(post.postedAt, settings.dateFormat) : null],
		["likes", optional(post.likes)], ["reposts", optional(post.reposts)], ["replies", optional(post.replies)], ["quotes", optional(post.quotes)],
		["bookmarks", optional(post.bookmarks)], ["views", optional(post.views)], ["lang", optional(post.lang)],
		["reply_to", optional(post.replyTo)], ["reply_to_url", optional(post.replyToUrl)],
		["quote_url", optional(post.quoteUrl)], ["quote_author_name", optional(post.quoteAuthorName)],
		["quote_author_screen_name", optional(post.quoteAuthorScreenName)], ["quote_author_avatar_url", optional(post.quoteAuthorAvatarUrl)], ["quote_text", optional(post.quoteText)],
		["community_note", optional(post.communityNote)], ["author_avatar_url", optional(post.authorAvatarUrl)], ["author_id", optional(post.authorId)],
		["author_description", optional(post.authorDescription)], ["author_followers", optional(post.authorFollowers)],
		["translated_text", optional(post.translation?.text)], ["translation_lang", optional(post.translation?.targetLang)], ["translation_source_lang", optional(post.translation?.sourceLang)],
	];
}

// The text a translated post shows first: X's translation, unless the original
// is preferred (translationFirst off).
function preferredText(post: PostData, settings: Pick<XClipperSettings, "translationFirst">): string {
	return post.translation && settings.translationFirst !== false ? post.translation.text : post.text;
}

function formatValues(post: PostData, savedAt: Date, settings: XClipperSettings): Map<string, unknown> {
	return new Map<string, unknown>([
		["author_name", post.authorName], ["author_screen_name", post.authorScreenName], ["post_id", post.id], ["post_url", post.url],
		["article_title", post.articleTitle || ""], ["post_text", preferredText(post, settings).replace(INLINE_MEDIA_MARKER, "")],
		["date_saved", propertyDate(savedAt)], ["saved_display", formatSavedDate(savedAt, settings.dateFormat)],
		...metadataValues(post, settings),
	]);
}

// Join " · "-separated segments, dropping any segment whose variable is missing.
function renderStats(format: string, values: ReadonlyMap<string, unknown>): string {
	return format.split(/\s+·\s+/).filter((segment) => [...segment.matchAll(/\[([a-z_]+)\]/g)].every(([, name]) => {
		const value = values.get(name);
		return value !== null && value !== undefined && value !== "";
	})).map((segment) => fillFormat(segment, new Map([...values].map(([key, value]) => [key, typeof value === "number" ? value.toLocaleString("en-US") : value]))))
		.filter(Boolean).join(" · ");
}

export function renderTitle(post: PostData, savedAt: Date, settings: XClipperSettings): string {
	const labels = settings.labels || DEFAULT_LABELS;
	const values = formatValues(post, savedAt, settings);
	const title = post.articleTitle ? fillFormat(labels.articleTitle, values) : "";
	const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();
	return oneLine(title) || oneLine(fillFormat(labels.title, values)) || oneLine(fillFormat(DEFAULT_LABELS.title, values));
}

// True when the frontmatter stores the post URL, which is how saved posts are
// recognized; otherwise the file name must carry the post ID.
function storesPostUrl(settings: XClipperSettings, compiled?: CompiledTemplates): boolean {
	try {
		const frontmatter = (compiled || compileTemplates(settings)).frontmatter;
		return Object.values(frontmatter).some((value) => typeof value === "string" && /^\{\{\s*post_url\s*\}\}$/.test(value));
	} catch { return false; }
}

// The note title is the file name. Links are removed from the post text (they make
// unreadable names); an X Article uses its headline. " (post ID)" is appended when
// needed to recognize the post later.
export function renderFileName(post: PostData, savedAt: Date, settings: XClipperSettings, compiled?: CompiledTemplates): string {
	// Line breaks and other control characters become spaces; then runs of spaces collapse to one.
	const clean = (value: string): string => [...value].map((character) => character.charCodeAt(0) < 0x20 ? " " : character).join("").replace(/[/\\:*?"<>|#[\]^]/g, "").replace(/\s+/g, " ").trim();
	const values = formatValues(post, savedAt, settings);
	// A translated post is named after the language shown first.
	const text = post.articleTitle || (post.textIsMarkdown ? post.text.replace(/\\(.)/g, "$1") : preferredText(post, settings)).replace(/https?:\/\/\S+/g, " ");
	const title = clean(renderTitle(post, savedAt, settings));
	values.set("author_name", clean(post.authorName) || "Unknown");
	values.set("post_text", clean(text) || title);
	values.set("title", title);
	values.set("article_title", clean(post.articleTitle || ""));
	const labels = settings.labels || DEFAULT_LABELS;
	const format = post.articleTitle ? labels.articleFileName || DEFAULT_LABELS.articleFileName : labels.fileName;
	const name = truncate(clean(fillFormat(format, values)), 150).replace(/[. ]+$/, "") || title || "post";
	const needsId = !storesPostUrl(settings, compiled) && !/\[post_id(?::\d+)?\]/.test(format);
	return `${name}${needsId ? ` (${post.id})` : ""}.md`;
}

// Local date and time in the form Obsidian recognizes as a "Date & time" property,
// so notes can be sorted and filtered by it.
export function propertyDate(date: Date): string {
	return moment(date).format("YYYY-MM-DDTHH:mm:ss");
}

// Uses Obsidian's bundled moment, which follows the app's display language.
export function formatSavedDate(date: Date, format = DEFAULT_DATE_FORMAT): string {
	return moment(date).format(format.trim() || DEFAULT_DATE_FORMAT);
}

function usesVariable(tokens: Token[], name: string): boolean {
	return tokens.some((token) => token.kind !== "text" && (token.name === name || (token.kind === "if" && usesVariable(token.children, name))));
}

// The note's cover image as a property value: a link to the downloaded file, or
// the image URL when it was not downloaded (none with "omit"). The article cover comes first, then
// the post's first image, its first video's thumbnail, then the quoted post's.
// What a note's cover comes from, in order of preference: the post's own images
// (the X Article cover first, thread included), its video's thumbnail, its link
// preview, then the quoted post's cover (its note's, or its image or video
// thumbnail when it is kept as a card). A "still" is an image outside the post's
// media; `name` is its file name after `post_<id>_` when it is downloaded.
export type CoverSource = { from: "media"; item: SourceMedia | MediaResult } | { from: "still"; url: string; name: string } | { from: "quote"; value: string };
type CoverData = Pick<NoteData, "post" | "media" | "quoteCover" | "thread">;
const videoThumbnail = (item: SourceMedia | undefined): CoverSource | undefined => item?.thumbnailUrl ? { from: "still", url: item.thumbnailUrl, name: `video_${item.index}_thumb` } : undefined;
// The cover from the post's own images or video, if it has any.
function ownCover(data: CoverData): CoverSource | undefined {
	const media = [...data.media, ...(data.thread ?? []).flatMap((part) => part.media)];
	const own = media.filter((item) => item.kind === "image" && !item.quoted && !item.excluded);
	const image = own.find((item) => item.cover) ?? own[0];
	if (image) return { from: "media", item: image };
	return videoThumbnail(media.find((item) => item.kind === "video" && !item.quoted && !item.excluded && item.thumbnailUrl));
}
// Whether the cover would be a link preview's image, if the post's link has one.
export function coverWantsLinkPreview(data: CoverData, settings: Pick<XClipperSettings, "linkCovers">): boolean {
	return settings.linkCovers && !ownCover(data);
}
export function coverSource(data: CoverData, settings: Pick<XClipperSettings, "linkCovers">): CoverSource | undefined {
	const own = ownCover(data);
	if (own) return own;
	if (settings.linkCovers && data.post.linkPreview?.imageUrl) return { from: "still", url: data.post.linkPreview.imageUrl, name: "preview" };
	if (data.quoteCover) return { from: "quote", value: data.quoteCover };
	const quoted = data.media.find((item) => item.kind === "image" && item.quoted && !item.excluded) ?? data.post.media.find((item) => item.kind === "image" && !item.excluded);
	if (quoted) return { from: "media", item: quoted };
	return videoThumbnail([...data.media, ...data.post.media].find((item) => item.kind === "video" && !item.excluded && item.thumbnailUrl));
}

// The [cover] value: a link to the downloaded file, else its URL. Like [media],
// with "omit" an image that was not downloaded leaves no URL behind (a still is
// kept when images are downloaded, since its download only failed).
export function noteCover(data: Pick<NoteData, "post" | "media" | "quoteCover" | "thread" | "coverPath">, settings: XClipperSettings): string | null {
	const source = coverSource(data, settings);
	if (!source) return null;
	if (source.from === "quote") return source.value;
	if (source.from === "still") return data.coverPath ? `[[${data.coverPath}]]` : settings.downloadImages || settings.skippedMediaMode !== "omit" ? source.url : null;
	const item = source.item;
	if ("localPath" in item && item.status === "downloaded" && item.localPath) return `[[${item.localPath}]]`;
	return settings.skippedMediaMode === "omit" && !("status" in item && item.status === "failed") ? null : item.sourceUrl;
}

function communityNoteBlock(post: PostData, labels: typeof DEFAULT_LABELS): string {
	return post.communityNote
		? [`> [!note] ${escapeMarkdown(labels.communityNote.trim() || DEFAULT_LABELS.communityNote)}`, ...escapeMarkdown(post.communityNote).split(/\r?\n/).map((line) => `> ${line}`.trimEnd())].join("\n") : "";
}

// A later post of the thread: a centered dot, then the post as in the default
// template, without the author header (it is the same author). Its quote is its
// quoted post's note, embedded, or else a card.
// A language's English name ("Spanish"), else its code.
export function languageName(code: string | undefined): string {
	if (!code) return "";
	try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code; } catch { return code; }
}

// The titles of a translated post's two languages, in the order they show.
function tabTitles(post: PostData, settings: XClipperSettings, labels: typeof DEFAULT_LABELS): [string, string] {
	const source = languageName(post.translation?.sourceLang);
	const translated = source ? fillFormat(labels.translatedTab || DEFAULT_LABELS.translatedTab, new Map([["source_language", source]])) : "Translation";
	const original = labels.originalTab || DEFAULT_LABELS.originalTab;
	const clean = (title: string): string => escapeMarkdown(title.replace(/\s+/g, " ").trim());
	return settings.translationFirst === false ? [clean(original), clean(translated)] : [clean(translated), clean(original)];
}

// The post text with X's translation, when there is one: both languages as plain
// text, the preferred one first (translationFirst), each after a paragraph
// holding its title, and an end marker (an HTML comment) after them. The plugin
// shows one language at a time (see tabs.ts); elsewhere they show one after the
// other.
export const LANGUAGES_END = "<!-- x-clipper-languages-end -->";
function languageTitle(title: string): string { return `<span class="x-clipper-language">${title}</span>`; }
function withTranslation(post: PostData, text: string, settings: XClipperSettings, labels: typeof DEFAULT_LABELS): string {
	if (!post.translation || !text.trim()) return text;
	const titles = tabTitles(post, settings, labels);
	const languages = settings.translationFirst === false ? [text, formatPostText(post.translation.text)] : [formatPostText(post.translation.text), text];
	return [languageTitle(titles[0]), languages[0], languageTitle(titles[1]), languages[1], LANGUAGES_END].join("\n\n");
}

// The note's one tab menu, at its top: it switches every translated post of the
// note (see tabs.ts). Without the plugin, it lists the two languages' titles.
function translationMenu(posts: PostData[], settings: XClipperSettings, labels: typeof DEFAULT_LABELS): string {
	const translated = posts.find((post) => post.translation);
	return translated ? ["> [!x-clipper-translation]", ...tabTitles(translated, settings, labels).map((title) => `> - ${title}`)].join("\n") : "";
}

export const THREAD_SEPARATOR = '<div class="x-clipper-thread-separator">·</div>';
function renderThreadPost(part: ThreadPost, settings: XClipperSettings, labels: typeof DEFAULT_LABELS): string {
	const { post, media } = part;
	const inline = (url: string): string => {
		const item = media.find((entry) => entry.inline && entry.sourceUrl === url);
		return item ? renderMedia(item, settings) : "";
	};
	const text = post.textIsMarkdown ? post.text.replace(INLINE_MEDIA_MARKER, (_match, url: string) => inline(url)).replace(/\n{3,}/g, "\n\n").trim() : formatPostText(post.text);
	const quotedMedia = media.filter((item) => item.quoted).map((item) => renderMedia(item, settings)).filter(Boolean);
	return [
		THREAD_SEPARATOR,
		withTranslation(post, text, settings, labels),
		...media.filter((item) => !item.quoted && !item.inline).map((item) => renderMedia(item, settings)),
		post.poll ? renderPoll(post.poll, labels) : "",
		part.quoteNote ? `![[${part.quoteNote.replace(/\.md$/, "")}]]` : post.quoteUrl || post.quoteText ? renderQuote(post, quotedMedia, labels) : "",
		communityNoteBlock(post, labels),
	].filter(Boolean).join("\n\n");
}

// What went wrong while making the note, one short line each in plain words,
// e.g. "Image 2 not downloaded: no longer on X", for the errors property that
// every note with problems gets (whatever the template).
export const ERRORS_PROPERTY = "errors";
export function noteErrors(data: NoteData): string[] {
	const failures = (media: readonly MediaResult[], post: string): string[] => media.filter((item) => item.status === "failed")
		.map((item) => noteError(`${post}${item.quoted ? "quoted post's " : ""}${item.kind} ${item.index} not downloaded`, item.error ?? ""));
	const translation = (post: PostData, label: string): string[] => post.translationIssue ? [`${label}: ${post.translationIssue}`] : [];
	return [
		...(data.issues ?? []),
		...translation(data.post, "Translation unavailable"),
		...failures(data.media, ""),
		...(data.thread ?? []).flatMap((part, index) => [...translation(part.post, `Post ${index + 2} translation unavailable`), ...failures(part.media, `post ${index + 2}, `)]),
		...(data.coverError ? [noteError("Cover image not downloaded", data.coverError)] : []),
	];
}

export function renderNote(data: NoteData, settings: XClipperSettings, compiled = compileTemplates(settings)): string {
	const { post } = data;
	const tags = normalizeTags([...data.manualTags, ...data.autoTags]);
	const saved = formatSavedDate(data.savedAt, settings.dateFormat);
	const values: Values = new Map<string, Value>([
		["title", renderTitle(post, data.savedAt, settings)], ["article_title", post.articleTitle || ""], ["post_id", post.id], ["post_url", post.url],
		["author_name", post.authorName], ["author_screen_name", post.authorScreenName], ["author_url", post.authorUrl], ["post_text", post.text.replace(INLINE_MEDIA_MARKER, "")],
		["post_type", post.articleTitle !== undefined || post.textIsMarkdown ? "article" : "post"],
		["tags", tags], ["manual_tags", normalizeTags(data.manualTags)], ["auto_tags", normalizeTags(data.autoTags)],
		["date_saved", propertyDate(data.savedAt)], ["saved_display", saved],
		["downloaded_media_count", data.media.filter((item) => item.status === "downloaded").length],
		["quote_note", data.quoteNote ? `[[${data.quoteNote.replace(/\.md$/, "")}]]` : null],
		["cover", noteCover(data, settings)],
		["thread_count", data.thread?.length ? data.thread.length + 1 : null],
		...metadataValues(post, settings),
	]);
	const counts = new Map<string, number>();
	for (const kind of ["image", "video"] as const) {
		values.set(`${kind}_urls`, post.media.filter((item) => item.kind === kind && !item.quoted && !item.excluded).map((item) => item.sourceUrl));
		values.set(`${kind}_paths`, data.media.filter((item) => item.kind === kind && item.status === "downloaded" && item.localPath).map((item) => item.localPath as string));
		// No media: the property is left out (null) rather than written as 0. The
		// Markdown body still shows 0 (set below).
		const count = [post, ...(data.thread ?? []).map((part) => part.post)].flatMap((item) => item.media).filter((item) => item.kind === kind && !item.quoted && !item.excluded).length;
		counts.set(`${kind}_count`, count);
		values.set(`${kind}_count`, count || null);
	}
	const frontmatter = frontmatterValues(compiled.frontmatter, values);
	// Added whatever the template, so that notes with failed downloads can be found.
	const errors = noteErrors(data);
	if (errors.length) frontmatter[ERRORS_PROPERTY] = errors;
	// Media the user removed: kept, so that it is never downloaded again.
	if (data.excludedMedia?.length) frontmatter[EXCLUDED_MEDIA_PROPERTY] = data.excludedMedia;
	// Not finished yet: found again by its link, whatever the template.
	if (data.pending) {
		if (typeof frontmatter.post_url !== "string") frontmatter.post_url = post.url;
		frontmatter[PENDING_PROPERTY] = true;
		if (data.pending.options.length) frontmatter[PENDING_OPTIONS_PROPERTY] = data.pending.options;
	}
	const body: Values = new Map([...values].map(([key, value]) => [key, typeof value === "string" ? escapeMarkdown(value) : value]));
	for (const [key, count] of counts) body.set(key, count);
	body.set("quote_note", values.get("quote_note") ?? null);
	// Article media goes where it appears in the article; the rest is in [media].
	const inlineMedia = (url: string): string => {
		const item = data.media.find((media) => media.inline && media.sourceUrl === url);
		return item ? renderMedia(item, settings) : "";
	};
	const labels = settings.labels || DEFAULT_LABELS;
	body.set("post_text", withTranslation(post, post.textIsMarkdown ? post.text.replace(INLINE_MEDIA_MARKER, (_match, url: string) => inlineMedia(url)).replace(/\n{3,}/g, "\n\n").trim() : formatPostText(post.text), settings, labels));
	body.set("translated_text", post.translation ? formatPostText(post.translation.text) : "");
	body.set("tags_inline", tags.map((tag) => `#${tag}`).join(" "));
	// With [article_cover] in the template, the cover is shown there instead of in [media].
	const coverApart = usesVariable(compiled.body, "article_cover");
	const ownMedia = data.media.filter((item) => !item.quoted && !item.inline && !(coverApart && item.cover));
	body.set("article_cover", data.media.filter((item) => item.cover && !item.quoted).map((item) => renderMedia(item, settings)).filter(Boolean).join("\n\n"));
	body.set("media", ownMedia.map((item) => renderMedia(item, settings)).filter(Boolean).join("\n\n"));
	for (const kind of ["image", "video"] as const) {
		const items = ownMedia.filter((item) => item.kind === kind);
		body.set(kind === "image" ? "images" : "videos", items.map((item) => renderMedia(item, settings)).filter(Boolean).join("\n\n"));
		body.set(`${kind}_links`, items.map((item) => mediaLink(item, settings)).filter(Boolean).join("\n\n"));
	}
	body.set("author_line", post.authorName ? labeled(labels.author, post.authorUrl ? link(post.authorName.replace(/[\r\n]+/g, " "), post.authorUrl) : escapeMarkdown(post.authorName)) : "");
	body.set("original_line", labeled(labels.original, link(labels.originalLink, post.url)));
	body.set("saved_line", labeled(labels.saved, escapeMarkdown(saved)));
	body.set("posted_line", post.postedAt ? labeled(labels.posted, escapeMarkdown(formatSavedDate(post.postedAt, settings.dateFormat))) : "");
	const replyName = post.replyTo ? `@${post.replyTo}` : "";
	body.set("reply_line", post.replyTo || post.replyToUrl ? labeled(labels.replyingTo, post.replyToUrl ? link(replyName || "post", post.replyToUrl) : escapeMarkdown(replyName)) : "");
	const quotedMedia = data.media.filter((item) => item.quoted).map((item) => renderMedia(item, settings)).filter(Boolean);
	body.set("quote_block", data.quoteNote ? `![[${data.quoteNote.replace(/\.md$/, "")}]]` : post.quoteUrl || post.quoteText ? renderQuote(post, quotedMedia, labels) : "");
	body.set("community_note_block", communityNoteBlock(post, labels));
	body.set("thread", (data.thread ?? []).map((part) => renderThreadPost(part, settings, labels)).join("\n\n"));
	body.set("stats_line", escapeMarkdown(renderStats(labels.stats, values)));
	body.set("poll_block", post.poll ? renderPoll(post.poll, labels) : "");
	const avatar = remoteAvatar(post.authorAvatarUrl, post.authorScreenName);
	body.set("author_avatar", avatar);
	body.set("author_header", renderAuthorHeader(post, avatar));
	const rows = Object.entries(frontmatter).map(([key, value]) => `| ${escapeMarkdown(key)} | ${escapeMarkdown((Array.isArray(value) ? value.join(", ") : String(value)).replace(/[\r\n]+/g, " "))} |`);
	body.set("properties", rows.length ? ["| Property | Value |", "| --- | --- |", ...rows].join("\n") : "");
	const render = (tokens: Token[]): string => tokens.map((token): string => {
		if (token.kind === "text") return token.text;
		const value = body.get(token.name);
		if (token.kind === "if") return (Array.isArray(value) ? value.length : value) ? render(token.children) : "";
		if (token.mediaSize) {
			const items = token.name === "images" ? ownMedia.filter((item) => item.kind === "image")
				: token.name === "videos" ? ownMedia.filter((item) => item.kind === "video") : ownMedia;
			return items.map((item) => renderMedia(item, settings, token.mediaSize)).filter(Boolean).join("\n\n");
		}
		if (Array.isArray(value)) throw new Error(`Use a display variable instead of the list [${token.name}] in Markdown.`);
		return value === null || value === undefined ? "" : String(value);
	}).join("");
	const rendered = render(compiled.body).replace(/^\n+|\n+$/g, "");
	// With translated posts shown in tabs, their tab menu comes first.
	const menu = rendered.includes(LANGUAGES_END) ? translationMenu([post, ...(data.thread ?? []).map((part) => part.post)], settings, labels) : "";
	const content = menu ? `${menu}\n\n${rendered}` : rendered;
	return `${rows.length ? `---\n${stringifyYaml(frontmatter).trimEnd()}\n---\n\n` : ""}${content}\n`;
}

export function previewData(settings: XClipperSettings, variant = "media"): NoteData {
	const dimensions = variant === "unknown" ? {} : variant === "portrait" ? { width: 720, height: 1280 }
		: variant === "square" ? { width: 1080, height: 1080 } : { width: 1280, height: 720 };
	const shared = variant === "media" || variant === "quotes";
	const media: SourceMedia[] = variant === "text" ? [] : [
		{ kind: "video", sourceUrl: "https://video.twimg.com/example.mp4", index: 1, ...dimensions },
		{ kind: "image", sourceUrl: "https://pbs.twimg.com/media/example.jpg", index: 2, ...(shared ? { width: 720, height: 1280 } : dimensions) },
	];
	return {
		post: { id: "123456789", url: "https://x.com/example/status/123456789", authorName: variant === "quotes" ? 'Example "Artist"' : "Example Author", authorScreenName: "example", authorUrl: "https://x.com/example", text: "Example post content.\nA second line with #tools.", media,
			authorAvatarUrl: "https://pbs.twimg.com/profile_images/1/example_400x400.jpg", postedAt: new Date("2025-12-31T09:30:00.000Z"), likes: 1234, reposts: 56, replies: 7, views: 89012, lang: "en",
			...(variant === "media" ? { quoteUrl: "https://x.com/someone/status/987654321", quoteAuthorName: "Someone", quoteAuthorScreenName: "someone", quoteAuthorAvatarUrl: "https://pbs.twimg.com/profile_images/2/someone_400x400.jpg", quoteText: "The quoted post." } : {}) },
		media: media.map((item) => (item.kind === "image" ? settings.downloadImages : settings.downloadVideos)
			? { ...item, status: "downloaded", localPath: `Saved/X/attachments/example.${item.kind === "image" ? "jpg" : "mp4"}` }
			: { ...item, status: "skipped" }),
		manualTags: variant === "quotes" ? [] : ["bookmarks"], autoTags: variant === "quotes" ? [] : ["tools"], savedAt: new Date("2026-01-01T12:00:00.000Z"),
	};
}

// Properties X Clipper reads back from saved notes. Without an essential one, a
// feature stops working or falls back; the others refine a feature.
export const PLUGIN_PROPERTIES: ReadonlyArray<{ name: string; essential: boolean; use: string }> = [
	{ name: "post_url", essential: true, use: "finds a post's note, to update it instead of saving a copy (without it, only a note title ending in the post ID is found)" },
	{ name: "tags", essential: true, use: "keeps your tags when a note is updated; recent tag suggestions; the tag filter of Update saved posts" },
	{ name: "date_saved", essential: true, use: "orders the recent tag suggestions; the saved date filter of Update saved posts (else the file's creation time is used)" },
	{ name: "date_posted", essential: false, use: "the posted date filter of Update saved posts" },
	{ name: "thread_count", essential: false, use: "Update saved posts updates a thread as a whole (else it looks for the thread separator in the note)" },
	{ name: "cover", essential: false, use: "a note quoting this post uses its cover (else its first image)" },
];
// The plugin's properties that a frontmatter template does not set.
export function missingPluginProperties(frontmatterTemplate: string): typeof PLUGIN_PROPERTIES {
	return PLUGIN_PROPERTIES.filter((property) => !new RegExp(`^[ \\t]*["']?${property.name}["']?[ \\t]*:`, "m").test(frontmatterTemplate));
}
