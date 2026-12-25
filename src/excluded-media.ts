import type { SourceMedia } from "./types";

// Media the user removed from a note, never downloaded again for it (by a clip,
// an update or a retry). Each entry names one file, either as its attachment's
// name ("post_<post id>_image_2", "post_<post id>_preview" for a cover) or as
// the ID X gives the file in its URL (for media that was never downloaded).
// A full media URL is accepted too.
export const EXCLUDED_MEDIA_PROPERTY = "excluded_media";

const ATTACHMENT_KEY = /post_\d+_[A-Za-z0-9_]+/;

// The name of a media's attachment, without its extension.
export function attachmentKey(postId: string, item: Pick<SourceMedia, "kind" | "index">): string {
	return `post_${postId}_${item.kind}_${item.index}`;
}

// The ID X gives a media file in its URL. A video's thumbnail has the same ID
// as the video. Other URLs give their host and path.
export function mediaUrlKey(value: string): string | undefined {
	let url: URL;
	try { url = new URL(value); } catch { return undefined; }
	if (!/^https?:$/.test(url.protocol)) return undefined;
	const path = url.pathname;
	const match = /^\/(?:media|tweet_video|tweet_video_thumb|card_img)\/([A-Za-z0-9_-]+)/.exec(path)
		?? /^\/(?:ext_tw_video|amplify_video|ext_tw_video_thumb|amplify_video_thumb)\/(\d+)\//.exec(path);
	return match ? match[1] : `${url.hostname}${path}`;
}

// A link to one of a post's media files on X (not a profile picture or an emoji).
export function isMediaUrl(value: string): boolean {
	let url: URL;
	try { url = new URL(value); } catch { return false; }
	return /^(?:pbs|video)\.twimg\.com$/.test(url.hostname) && /^\/(?:media|tweet_video|tweet_video_thumb|card_img|ext_tw_video|amplify_video|ext_tw_video_thumb|amplify_video_thumb)\//.test(url.pathname);
}

// "Image 2", "Video 1", "Cover" for an attachment's name.
export function attachmentLabel(name: string): string {
	const media = /^post_\d+_(image|video)_(\d+)(_thumb)?$/.exec(name);
	if (media) return media[3] ? `Video ${media[2]}'s still image` : `${media[1] === "image" ? "Image" : "Video"} ${media[2]}`;
	return /_preview$/.test(name) ? "Link preview image" : "Media";
}

// An entry of the property as written by a person or by X Clipper.
export function excludedKey(entry: string): string {
	const value = entry.trim();
	if (/^https?:\/\//i.test(value)) return mediaUrlKey(value) ?? value;
	return ATTACHMENT_KEY.exec(value)?.[0] ?? value;
}

export function readExcluded(properties: Record<string, unknown> | undefined): string[] {
	const value = properties?.[EXCLUDED_MEDIA_PROPERTY];
	const list: unknown[] = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
	return list.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim());
}

// Whether one of the post's media (or a cover still, by its name) is excluded.
export function excludedFrom(entries: readonly string[]): (postId: string, item: Pick<SourceMedia, "kind" | "index" | "sourceUrl">) => boolean {
	const keys = new Set(entries.map(excludedKey));
	return (postId, item) => keys.has(attachmentKey(postId, item)) || keys.has(mediaUrlKey(item.sourceUrl) ?? item.sourceUrl);
}
export function stillExcluded(entries: readonly string[], postId: string, name: string, url: string): boolean {
	const keys = new Set(entries.map(excludedKey));
	return keys.has(`post_${postId}_${name}`) || keys.has(mediaUrlKey(url) ?? url);
}

// The note's text without the given embeds and links. A line left empty (or
// only a callout's ">") is removed, and runs of blank lines are collapsed.
export function removeMediaReferences(content: string, attachmentPath: string | undefined, url: string | undefined): string {
	const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const patterns: RegExp[] = [];
	if (attachmentPath) patterns.push(new RegExp(`!?\\[\\[${escape(attachmentPath)}(?:\\|[^\\]]*)?\\]\\]`, "g"));
	const key = url ? mediaUrlKey(url) : undefined;
	const linkUrl = /!?\[(?:[^\]\\]|\\.)*\]\(<?(https?:\/\/[^)\s>]+)>?\)/g;
	const lines = content.split("\n");
	const result: string[] = [];
	for (const line of lines) {
		let next = line;
		for (const pattern of patterns) next = next.replace(pattern, "");
		if (key) next = next.replace(linkUrl, (match: string, target: string) => mediaUrlKey(target) === key ? "" : match);
		if (next !== line && /^[\s>]*$/.test(next)) continue;
		result.push(next);
	}
	return result.join("\n").replace(/(\n>[ \t]*){2,}\n/g, "\n>\n").replace(/\n{3,}/g, "\n\n");
}

// Whether a property value names the media (its attachment's path or its URL).
export function namesMedia(value: string, attachmentPath: string | undefined, url: string | undefined): boolean {
	if (attachmentPath && value.includes(attachmentPath)) return true;
	const key = url ? mediaUrlKey(url) : undefined;
	const found = /https?:\/\/[^\s)>"']+/.exec(value);
	return key !== undefined && found !== null && mediaUrlKey(found[0]) === key;
}
