import type { Plugin } from "obsidian";
import type { SourceMedia } from "./types";

interface Size { width?: number; height?: number; }
export type MediaSizeOptions = Record<string, Size>;
const MAX_SIZE = 10000;
const axes = ["size", "landscape", "portrait", "square"];

export function isMediaVariable(value: string): boolean {
	return /^(media|images|videos)(?:\s|$)/.test(value);
}

export function parseMediaSizeOptions(name: string, input: string): MediaSizeOptions {
	const allowed = name === "media" ? [...axes, ...axes.map((axis) => `image_${axis}`), ...axes.map((axis) => `video_${axis}`)] : axes;
	const result: MediaSizeOptions = Object.create(null) as MediaSizeOptions;
	for (const option of input.trim().split(/\s+/)) {
		const match = option.match(/^([a-z_]+)=(\d+|\d*x\d+)$/i);
		if (!match || !allowed.includes(match[1])) throw new Error(`Invalid media size option: ${option}. Example: [${name} landscape=640 portrait=x640]`);
		const [, key, dimensions] = match;
		if (Object.prototype.hasOwnProperty.call(result, key)) throw new Error(`Duplicate media size option: ${key}`);
		const [width, height] = dimensions.toLowerCase().split("x").map((value) => value ? Number(value) : undefined);
		for (const value of [width, height]) {
			if (value !== undefined && (!Number.isSafeInteger(value) || value < 1 || value > MAX_SIZE)) throw new Error(`Media sizes must be between 1 and ${MAX_SIZE} pixels.`);
		}
		result[key] = { width, height };
	}
	return result;
}

export function mediaDisplayWidth(item: SourceMedia, options: MediaSizeOptions): number | undefined {
	const dimensionsKnown = typeof item.width === "number" && Number.isFinite(item.width) && item.width > 0
		&& typeof item.height === "number" && Number.isFinite(item.height) && item.height > 0;
	const width = item.width as number;
	const height = item.height as number;
	const orientation = dimensionsKnown ? width === height ? "square" : width > height ? "landscape" : "portrait" : undefined;
	const get = (key: string): Size | undefined => options[`${item.kind}_${key}`] || options[key];
	const size = (orientation ? get(orientation) || (orientation === "square" ? get("landscape") : undefined) : undefined) || get("size");
	if (!size) return undefined;
	if (!dimensionsKnown) return size.width;
	const scale = Math.min(size.width === undefined ? Infinity : size.width / width, size.height === undefined ? Infinity : size.height / height);
	return Math.min(MAX_SIZE, Math.max(1, Math.round(width * scale)));
}

// Obsidian forwards pipe dimensions to image elements, but its native video
// loader leaves them on the embed container. Respect them on generated videos
// in Reading view and Live Preview without replacing Obsidian's file embeds.
export function applyVideoEmbedSize(video: HTMLVideoElement): void {
	const embed = video.closest(".internal-embed.video-embed");
	if (!embed) return;
	const path = embed.getAttribute("src") || "";
	if (!/(?:^|\/)post_\d+_video_\d+(?:_\d+)?\.(mp4|webm|mov)$/i.test(path)) return;
	const value = embed.getAttribute("width") || "";
	if (!/^\d+$/.test(value)) return;
	const width = Number(value);
	if (width < 1 || width > MAX_SIZE) return;
	video.setCssStyles({ width: `${width}px` });
	video.setAttribute("data-x-clipper-sized", "true");
}

export function registerMediaSizing(plugin: Plugin, rootDocument: Document = activeDocument): void {
	const documents = new Map<Document, EventListener>();
	const install = (doc: Document): void => {
		if (documents.has(doc)) return;
		const handler: EventListener = (event) => {
			const target = event.target as HTMLVideoElement | null;
			if (target?.tagName === "VIDEO") applyVideoEmbedSize(target);
		};
		doc.addEventListener("loadedmetadata", handler, true);
		doc.querySelectorAll<HTMLVideoElement>(".video-embed[width] video").forEach(applyVideoEmbedSize);
		documents.set(doc, handler);
	};
	const remove = (doc: Document): void => {
		const handler = documents.get(doc);
		if (handler) doc.removeEventListener("loadedmetadata", handler, true);
		documents.delete(doc);
	};
	install(rootDocument);
	plugin.app.workspace.iterateAllLeaves((leaf) => install(leaf.view.containerEl.ownerDocument));
	plugin.registerEvent(plugin.app.workspace.on("window-open", (_workspaceWindow, win) => install(win.document)));
	plugin.registerEvent(plugin.app.workspace.on("window-close", (_workspaceWindow, win) => remove(win.document)));
	plugin.registerMarkdownPostProcessor((element) => element.querySelectorAll<HTMLVideoElement>(".video-embed[width] video").forEach(applyVideoEmbedSize));
	plugin.register(() => { for (const doc of documents.keys()) remove(doc); });
}
