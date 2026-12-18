// X Articles (long-form posts) arrive from FxTwitter as Draft.js-style content.
// Adapted from https://github.com/lucassynnott/x-clipper (MIT).
import { record } from "./constants";
import type { SourceMedia } from "./types";

type Entity = { type?: string; data: Record<string, unknown> };
type Range = { start: number; end: number; open: string; close: string; priority: number; code: boolean };

const STYLE_MARKERS: Record<string, [string, string]> = {
	bold: ["**", "**"], italic: ["*", "*"], strikethrough: ["~~", "~~"], code: ["`", "`"],
};
const BLOCK_PREFIXES: Record<string, string> = {
	"header-one": "# ", "header-two": "## ", "header-three": "### ", "header-four": "#### ", "header-five": "##### ", "header-six": "###### ",
	"unordered-list-item": "- ", "ordered-list-item": "1. ",
};

function escapeChar(char: string): string {
	return /[\\`*_[\]<>#!|~{}$]/.test(char) ? `\\${char}` : char;
}
function safeUrl(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try {
		const url = new URL(value);
		return ["https:", "http:"].includes(url.protocol) ? url.href.replace(/</g, "%3C").replace(/>/g, "%3E") : undefined;
	} catch { return undefined; }
}

function entityMap(value: unknown): Map<string, Entity> {
	const result = new Map<string, Entity>();
	const add = (key: unknown, raw: unknown): void => {
		const outer = record(raw);
		const entity = outer.value !== undefined ? record(outer.value) : outer;
		result.set(String(key), { type: typeof entity.type === "string" ? entity.type : undefined, data: record(entity.data) });
	};
	if (Array.isArray(value)) { for (const item of value) if (record(item).key !== undefined) add(record(item).key, item); }
	else for (const [key, item] of Object.entries(record(value))) add(key, item);
	return result;
}

function ranges(block: Record<string, unknown>, key: "inlineStyleRanges" | "entityRanges"): Array<{ offset: number; length: number; style?: unknown; key?: unknown }> {
	const value = block[key];
	if (!Array.isArray(value)) return [];
	return value.map(record).filter((range) => Number.isSafeInteger(range.offset) && Number.isSafeInteger(range.length))
		.map((range) => ({ ...range, offset: range.offset as number, length: range.length as number }));
}

// Apply inline styles and links as properly nested Markdown. Plain characters are
// escaped so post content cannot inject embeds, wiki links or template syntax.
function inlineMarkdown(block: Record<string, unknown>, entities: Map<string, Entity>): string {
	const text = typeof block.text === "string" ? block.text : "";
	const chars = [...text];
	const all: Range[] = [];
	for (const range of ranges(block, "inlineStyleRanges")) {
		const style = String(range.style).toLowerCase();
		const marker = STYLE_MARKERS[style];
		if (marker) all.push({ start: range.offset, end: range.offset + range.length, open: marker[0], close: marker[1], priority: 1, code: style === "code" });
	}
	for (const range of ranges(block, "entityRanges")) {
		const entity = entities.get(String(range.key));
		const url = entity?.type === "LINK" ? safeUrl(entity.data.url ?? entity.data.expanded_url ?? entity.data.href) : undefined;
		if (url) all.push({ start: range.offset, end: range.offset + range.length, open: "[", close: `](<${url}>)`, priority: 0, code: false });
	}
	// Draft.js offsets count UTF-16 code units; map them onto code points.
	const unitToIndex = new Map<number, number>();
	let unit = 0;
	chars.forEach((char, index) => { unitToIndex.set(unit, index); unit += char.length; });
	unitToIndex.set(unit, chars.length);
	const valid = all.map((range) => ({ ...range, start: unitToIndex.get(range.start) ?? -1, end: unitToIndex.get(Math.min(range.end, unit)) ?? -1 }))
		.filter((range) => range.start >= 0 && range.end > range.start);
	let output = "";
	for (let index = 0; index <= chars.length; index++) {
		output += valid.filter((range) => range.end === index).sort((a, b) => b.start - a.start || b.priority - a.priority).map((range) => range.close).join("");
		output += valid.filter((range) => range.start === index).sort((a, b) => b.end - a.end || a.priority - b.priority).map((range) => range.open).join("");
		if (index < chars.length) {
			const inCode = valid.some((range) => range.code && range.start <= index && index < range.end);
			output += inCode ? chars[index].replace(/`/g, "'") : escapeChar(chars[index]);
		}
	}
	return output;
}

function fence(content: string, info = ""): string {
	const longest = Math.max(2, ...(content.match(/`+/g) || []).map((run) => run.length));
	const marker = "`".repeat(longest + 1);
	return `${marker}${info}\n${content}\n${marker}`;
}

function atomicMarkdown(block: Record<string, unknown>, entities: Map<string, Entity>, media: Map<string, string>): string {
	const parts: string[] = [];
	for (const range of ranges(block, "entityRanges")) {
		const entity = entities.get(String(range.key));
		const data = entity?.data || {};
		if (entity?.type === "MARKDOWN" && typeof data.markdown === "string") {
			// Code snippets are stored as fenced Markdown; keep them, but never as live Markdown.
			const code = data.markdown.trim().match(/^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n\1$/);
			parts.push(code ? fence(code[3], code[2].replace(/[`\s]/g, "")) : data.markdown.trim().split("\n").map((line) => [...line].map(escapeChar).join("")).join("\n"));
		} else if (entity?.type === "TWEET" && /^\d+$/.test(idText(data.tweetId))) {
			parts.push(`https://x.com/i/status/${idText(data.tweetId)}`);
		} else if (entity?.type === "MEDIA" && Array.isArray(data.mediaItems)) {
			for (const item of data.mediaItems.map(record)) {
				const url = media.get(idText(item.mediaId));
				if (url) parts.push(`${MARKER_START}${url}${MARKER_END}`);
			}
		} else if (entity?.type === "DIVIDER") {
			parts.push("---");
		} else if (entity?.type === "LATEX") {
			const latex = typeof data.latex === "string" ? data.latex : typeof block.text === "string" ? block.text.trim() : "";
			if (latex && !latex.includes("$$")) parts.push(`$$\n${latex}\n$$`);
		}
	}
	return parts.join("\n\n");
}

// Placeholder for an article image/video at its position in the text. The note
// renderer replaces it with the downloaded file (or link), so it never reaches a note.
const MARKER_START = "\uE000", MARKER_END = "\uE001";
export const INLINE_MEDIA_MARKER = /\uE000([^\uE000\uE001\s]+)\uE001/g;
// An ID given as a string or a number, as text; anything else is no ID.
function idText(value: unknown): string {
	return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

export function inlineMediaUrls(markdown: string): string[] {
	return [...markdown.matchAll(INLINE_MEDIA_MARKER)].map((match) => match[1]);
}

// Article media entities are referenced from the text by their media ID.
function mediaById(article: Record<string, unknown>): Map<string, string> {
	const result = new Map<string, string>();
	for (const item of Array.isArray(article.media_entities) ? article.media_entities : []) {
		const media = articleMediaItem(item);
		const raw = record(item);
		if (!media) continue;
		for (const key of [raw.media_id, raw.id, record(raw.media_info).id_str]) if (typeof key === "string" && key) result.set(key, media.sourceUrl);
	}
	return result;
}

export function articleToMarkdown(article: unknown): string {
	const content = record(record(article).content);
	const entities = entityMap(content.entityMap);
	const media = mediaById(record(article));
	const blocks = Array.isArray(content.blocks) ? content.blocks.map(record) : [];
	const lines: string[] = [];
	for (const block of blocks) {
		if (block.type === "atomic") {
			const atomic = atomicMarkdown(block, entities, media);
			if (atomic) lines.push(atomic);
			continue;
		}
		if (block.type === "code-block") {
			const code = typeof block.text === "string" ? block.text.replace(/\s+$/, "") : "";
			if (code) lines.push(fence(code));
			continue;
		}
		const text = inlineMarkdown(block, entities).trim();
		if (!text) continue;
		if (block.type === "blockquote") lines.push(`> ${text.replace(/\n/g, "\n> ")}`);
		else lines.push(`${BLOCK_PREFIXES[String(block.type)] || ""}${text}`);
	}
	// Consecutive list items read better without blank lines between them.
	return lines.reduce((output, line, index) => {
		const listItem = /^(?:- |1\. )/;
		const separator = index === 0 ? "" : listItem.test(line) && listItem.test(lines[index - 1]) ? "\n" : "\n\n";
		return output + separator + line;
	}, "");
}

// URL of the article's cover image, if it has a usable one.
export function articleCoverUrl(article: unknown): string | undefined {
	const cover = record(article).cover_media;
	return cover === undefined || cover === null ? undefined : articleMediaItem(cover)?.sourceUrl;
}

export function articleTitle(article: unknown): string {
	const title = record(article).title;
	return typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
}

function articleMediaItem(value: unknown): Omit<SourceMedia, "index"> | undefined {
	const outer = record(value);
	const info = outer.media_info !== undefined ? record(outer.media_info) : outer;
	const type = typeof info.__typename === "string" ? info.__typename : "";
	if (type === "ApiVideo" || type === "ApiGif") {
		const raw = Array.isArray(info.variants) ? info.variants : record(info.video_info).variants;
		const best = (Array.isArray(raw) ? raw.map(record) : [])
			.filter((variant) => typeof variant.url === "string" && (variant.content_type === "video/mp4" || /\.mp4(?:$|\?)/.test(variant.url)))
			.sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))[0];
		return typeof best?.url === "string" ? { kind: "video", sourceUrl: best.url } : undefined;
	}
	for (const key of ["original_img_url", "media_url_https", "media_url", "url"]) {
		const url = info[key];
		if (typeof url === "string" && url) {
			const width = info.original_img_width, height = info.original_img_height;
			const dimension = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 1000000;
			return { kind: "image", sourceUrl: url, ...(dimension(width) && dimension(height) ? { width, height } : {}) };
		}
	}
	return undefined;
}

// Cover image first, then the other media, without duplicating URLs already in the
// post. Media placed in the text by articleToMarkdown is flagged inline.
export function articleMedia(article: unknown, existing: string[] = [], inline: string[] = []): Array<Omit<SourceMedia, "index">> {
	const placed = new Set(inline);
	const source = record(article);
	const seen = new Set(existing);
	const result: Array<Omit<SourceMedia, "index">> = [];
	const entities: unknown[] = Array.isArray(source.media_entities) ? source.media_entities as unknown[] : [];
	for (const item of [source.cover_media, ...entities]) {
		const media = item === undefined || item === null ? undefined : articleMediaItem(item);
		if (media && !seen.has(media.sourceUrl)) { seen.add(media.sourceUrl); result.push(placed.has(media.sourceUrl) ? { ...media, inline: true } : media); }
	}
	return result;
}
