import { requestUrl, TFile, normalizePath } from "obsidian";
import type { Vault } from "obsidian";
import type { XClipperSettings } from "./constants";
import { errorMessage } from "./types";
import { webUrl } from "./link-cover";
import { INTERRUPTED, inBackground, wentToBackground } from "./app-state";
import { isNetworkError } from "./errors";

// A connection error while Obsidian was in the background (mobile) says it was
// interrupted rather than that there was no connection. Still in the background,
// it fails at once, so that the note is saved without waiting (the pending clip
// downloads the file once Obsidian is back); back already, it tries once more.
export async function resumable<T>(task: () => Promise<T>, settle = RESUME_DELAY): Promise<T> {
	const start = Date.now();
	try { return await task(); }
	catch (error) {
		if (!isNetworkError(error) || !wentToBackground(start)) throw error;
		if (inBackground()) throw new Error(INTERRUPTED);
		// The connection takes a moment to come back.
		await new Promise((resolve) => window.setTimeout(resolve, settle));
		const again = Date.now();
		try { return await task(); }
		catch (retry) { throw isNetworkError(retry) && wentToBackground(again) ? new Error(INTERRUPTED) : retry; }
	}
}
export const RESUME_DELAY = 1500;
import type { MediaResult, PostData, SourceMedia } from "./types";

export function mediaUrl(value: string): string {
	const url = new URL(value);
	if (url.protocol !== "https:" || url.username || url.password || url.port || !(url.hostname === "twimg.com" || url.hostname.endsWith(".twimg.com"))) throw new Error("Media URL must use HTTPS on a trusted twimg.com host");
	return url.href;
}
function extension(item: SourceMedia, contentType: string, url: string): string {
	const mime = contentType.split(";")[0].trim().toLowerCase();
	const formats: Record<string, string> = item.kind === "image"
		? { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif" }
		: { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
	if (Object.prototype.hasOwnProperty.call(formats, mime)) return formats[mime];
	if (!mime || mime === "application/octet-stream") {
		const parsed = new URL(url);
		const ext = (parsed.searchParams.get("format") || parsed.pathname.split(".").pop() || "").toLowerCase();
		const allowed = item.kind === "image" ? ["jpg", "jpeg", "png", "gif", "webp", "avif"] : ["mp4", "webm", "mov"];
		if (allowed.includes(ext)) return ext === "jpeg" ? "jpg" : ext;
	}
	throw new Error(`Unexpected media content type: ${mime || "missing"}`);
}
// Writes `base.ext`, or `base_1.ext` and so on when the name is taken. A file of
// a note being updated (`replaceable`) is overwritten in place instead.
async function saveFile(vault: Vault, base: string, ext: string, buffer: ArrayBuffer, replaceable: ReadonlySet<string> | undefined, createdFiles: TFile[]): Promise<TFile> {
	for (let suffix = 0; suffix < 100; suffix++) {
		const path = `${base}${suffix ? `_${suffix}` : ""}.${ext}`;
		const current = vault.getAbstractFileByPath(path);
		if (current instanceof TFile && replaceable?.has(path)) { await vault.modifyBinary(current, buffer); return current; }
		if (current) continue;
		try { const saved = await vault.createBinary(path, buffer); createdFiles.push(saved); return saved; }
		catch (error) { if (!vault.getAbstractFileByPath(path)) throw error; }
	}
	throw new Error("Could not find an unused media filename");
}
export type MediaRequest = (url: string, headers?: Record<string, string>) => Promise<{ status: number; headers: Record<string, string>; arrayBuffer: ArrayBuffer }>;
// A response is held in memory whole, so a large video downloaded at once can
// crash the app (phones first). Videos are fetched in parts of this size and
// appended to the file instead.
export const VIDEO_PART_BYTES = 8 * 1024 * 1024;
function header(headers: Record<string, string>, name: string): string {
	return Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] || "";
}
// Called when a video turns out to take more than one part. The returned signal
// cancels the download; `update` receives the bytes saved so far, `end` comes last.
export interface VideoDownload { signal: AbortSignal; update(received: number): void; end(): void; }
export type ObserveVideo = (post: PostData, item: SourceMedia, total: number | undefined) => VideoDownload;
export interface DownloadOptions {
	request?: MediaRequest;
	// Files (of a note being updated) that may be overwritten in place, so their
	// names and the links to them stay the same.
	replaceable?: ReadonlySet<string>;
	observe?: ObserveVideo;
	// Updating a note without downloading these again: an item reuses the file
	// the note already has (among `replaceable`), or else is skipped (downloaded
	// with `missing`: only the files the note lacks are downloaded).
	keep?: { images?: boolean; videos?: boolean; missing?: boolean };
	// Removes an incomplete video file (following the user's deletion preference).
	trash?: (file: TFile) => Promise<void>;
}
// The file a note already has for `base` (as `base.ext` or `base_N.ext`).
export function existingFile(base: string, files: ReadonlySet<string> | undefined): string | undefined {
	const pattern = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:_\\d+)?\\.[A-Za-z0-9]+$`);
	return [...files ?? []].find((path) => pattern.test(path));
}
const defaultRequest: MediaRequest = (url, headers) => requestUrl({ url, method: "GET", ...(headers ? { headers } : {}) });
// "bytes 0-8388607/57268135" → start 0 and total 57268135 (total undefined if "*").
function contentRange(value: string): { start: number; total?: number } | undefined {
	const match = value.match(/^bytes\s+(\d+)-\d+\/(\d+|\*)$/i);
	return match ? { start: Number(match[1]), ...(match[2] === "*" ? {} : { total: Number(match[2]) }) } : undefined;
}
async function fetchMedia(request: MediaRequest, url: string, item: SourceMedia, headers?: Record<string, string>): Promise<{ ext: string; buffer: ArrayBuffer; range?: { start: number; total?: number } }> {
	const response = await request(url, headers);
	if (response.status >= 400) throw new Error(`Media server returned ${response.status}`);
	const ext = extension(item, header(response.headers, "content-type"), url);
	if (!response.arrayBuffer.byteLength) throw new Error("Media response is empty");
	return { ext, buffer: response.arrayBuffer, ...(response.status === 206 ? { range: contentRange(header(response.headers, "content-range")) } : {}) };
}
// Saves a video part by part. A server that ignores the range sends the whole
// file at once, which is saved as is. Without Vault.appendBinary (Obsidian
// before 1.12.3) the video is downloaded at once.
async function saveVideo(vault: Vault, url: string, post: PostData, item: SourceMedia, base: string, ensureFolder: () => Promise<void>, createdFiles: TFile[], options: DownloadOptions): Promise<TFile> {
	const request = options.request ?? defaultRequest;
	const part = (from: number): Record<string, string> => ({ Range: `bytes=${from}-${from + VIDEO_PART_BYTES - 1}` });
	const first = await fetchMedia(request, url, item, typeof vault.appendBinary === "function" ? part(0) : undefined);
	if (first.range && first.range.start !== 0) throw new Error("Media server returned the wrong part of the video");
	await ensureFolder();
	const file = await saveFile(vault, base, first.ext, first.buffer, options.replaceable, createdFiles);
	const total = first.range?.total;
	let received = first.buffer.byteLength;
	let last = received;
	// No range: the whole file came at once. With an unknown total, a part shorter than asked is the last one.
	const more = (): boolean => Boolean(first.range) && (total === undefined ? last === VIDEO_PART_BYTES : received < total);
	if (!more()) return file;
	const download = options.observe?.(post, item, total);
	const stopIfCanceled = (): void => { if (download?.signal.aborted) throw new Error("Download canceled"); };
	try {
		download?.update(received);
		while (more()) {
			stopIfCanceled();
			const next = await fetchMedia(request, url, item, part(received));
			stopIfCanceled(); // A part takes a while to arrive.
			if (next.range?.start !== received) throw new Error("Media server returned the wrong part of the video");
			await vault.appendBinary(file, next.buffer);
			received += last = next.buffer.byteLength;
			download?.update(received);
		}
	} catch (error) {
		// Remove an incomplete new file; the note links the video instead.
		const index = createdFiles.indexOf(file);
		if (index >= 0 && options.trash) { createdFiles.splice(index, 1); await options.trash(file).catch(() => undefined); }
		throw error;
	} finally { download?.end(); }
	return file;
}
export function attachmentsFolder(settings: XClipperSettings): string {
	return normalizePath(settings.postsFolder ? `${settings.postsFolder}/attachments` : "attachments");
}

// Saves one image that is not part of the post's media (a video thumbnail or a
// link preview, for the note's cover) as `<base>.<ext>`. A link preview's image
// can be on any public web host.
export async function downloadStill(url: string, base: string, vault: Vault, ensureFolder: () => Promise<void>, options: DownloadOptions = {}, createdFiles: TFile[] = []): Promise<TFile> {
	const source = webUrl(url);
	if (!source) throw new Error("Image URL must use HTTPS on a public host");
	const { ext, buffer } = await resumable(() => fetchMedia(options.request ?? defaultRequest, source, { kind: "image", sourceUrl: source, index: 0 }));
	await ensureFolder();
	return saveFile(vault, base, ext, buffer, options.replaceable, createdFiles);
}

export async function downloadMedia(post: PostData, settings: XClipperSettings, vault: Vault, ensureFolder: (path: string) => Promise<void>, options: DownloadOptions = {}): Promise<{ items: MediaResult[]; createdFiles: TFile[] }> {
	const { request = defaultRequest, replaceable } = options;
	const items: MediaResult[] = [];
	const createdFiles: TFile[] = [];
	const folder = attachmentsFolder(settings);
	for (const item of post.media) {
		if (!(item.kind === "image" ? settings.downloadImages : settings.downloadVideos)) { items.push({ ...item, status: "skipped" }); continue; }
		const base = `${folder}/post_${post.id}_${item.kind}_${item.index}`;
		if (item.kind === "image" ? options.keep?.images : options.keep?.videos) {
			const kept = existingFile(base, replaceable);
			if (kept || !options.keep?.missing) {
				items.push(kept ? { ...item, status: "downloaded", localPath: kept } : { ...item, status: "skipped" });
				continue;
			}
		}
		try {
			const url = mediaUrl(item.sourceUrl);
			let saved: TFile;
			if (item.kind === "video") saved = await resumable(() => saveVideo(vault, url, post, item, base, () => ensureFolder(folder), createdFiles, options));
			else {
				const { ext, buffer } = await resumable(() => fetchMedia(request, url, item));
				await ensureFolder(folder);
				saved = await saveFile(vault, base, ext, buffer, replaceable, createdFiles);
			}
			items.push({ ...item, status: "downloaded", localPath: saved.path });
		} catch (error) { items.push({ ...item, status: "failed", error: errorMessage(error) }); }
	}
	return { items, createdFiles };
}

// Profile pictures are shown remotely (not downloaded). X's default "_normal"
// file is 48px; request the 400px version so it stays sharp on high-DPI screens.
export function avatarUrl(value: string): string {
	return value.replace(/_(?:normal|bigger|mini|200x200)(\.[A-Za-z]+)$/, "_400x400$1");
}
