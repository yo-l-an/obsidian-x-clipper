import { requestUrl, TFile, normalizePath, Platform } from "obsidian";
import type { Vault } from "obsidian";
import type { XClipperSettings } from "./constants";
import { errorMessage } from "./types";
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
export type MediaRequest = (url: string, method?: "GET" | "HEAD") => Promise<{ status: number; headers: Record<string, string>; arrayBuffer: ArrayBuffer }>;
// A download is held in memory whole, so a long video can crash the app (phones first).
// Larger videos are linked instead of saved.
export function maxVideoBytes(): number { return (Platform.isMobile ? 40 : 300) * 1024 * 1024; }
const megabytes = (bytes: number): string => `${Math.ceil(bytes / 1024 / 1024)} MB`;
function header(headers: Record<string, string>, name: string): string {
	return Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] || "";
}
// The encoding to download: the best one whose size (bitrate × length) fits the
// limit. Without that information the server is asked for the file size first.
async function videoToDownload(item: SourceMedia, request: MediaRequest, limit: number): Promise<string> {
	const tooLarge = (bytes: number): Error => new Error(`Video too large to download (about ${megabytes(bytes)}; the limit is ${megabytes(limit)}). It is linked instead`);
	const sized = item.duration ? (item.encodings ?? []).filter((encoding) => encoding.bitrate) : [];
	if (sized.length) {
		const size = (bitrate: number): number => bitrate * (item.duration as number) / 8;
		const fitting = sized.find((encoding) => size(encoding.bitrate as number) <= limit);
		if (fitting) return mediaUrl(fitting.url);
		throw tooLarge(Math.min(...sized.map((encoding) => size(encoding.bitrate as number))));
	}
	const url = mediaUrl(item.sourceUrl);
	let length = 0;
	try {
		const head = await request(url, "HEAD");
		length = Number(header(head.headers, "content-length")) || 0;
	} catch { /* Unknown size: try the download. */ }
	if (length > limit) throw tooLarge(length);
	return url;
}
// `replaceable` lists files (of a note being updated) that may be overwritten in
// place, so their names and the links to them stay the same.
export async function downloadMedia(post: PostData, settings: XClipperSettings, vault: Vault, ensureFolder: (path: string) => Promise<void>, request: MediaRequest = (url, method = "GET") => requestUrl({ url, method }), replaceable?: ReadonlySet<string>, videoLimit = maxVideoBytes()): Promise<{ items: MediaResult[]; createdFiles: TFile[] }> {
	const items: MediaResult[] = [];
	const createdFiles: TFile[] = [];
	const folder = normalizePath(settings.postsFolder ? `${settings.postsFolder}/attachments` : "attachments");
	for (const item of post.media) {
		if (!(item.kind === "image" ? settings.downloadImages : settings.downloadVideos)) { items.push({ ...item, status: "skipped" }); continue; }
		try {
			const url = item.kind === "video" ? await videoToDownload(item, request, videoLimit) : mediaUrl(item.sourceUrl);
			const response = await request(url);
			if (response.status >= 400) throw new Error(`Media server returned ${response.status}`);
			const ext = extension(item, header(response.headers, "content-type"), url);
			const buffer = response.arrayBuffer;
			if (!buffer.byteLength) throw new Error("Media response is empty");
			await ensureFolder(folder);
			const saved = await saveFile(vault, `${folder}/post_${post.id}_${item.kind}_${item.index}`, ext, buffer, replaceable, createdFiles);
			items.push({ ...item, status: "downloaded", localPath: saved.path });
		} catch (error) { items.push({ ...item, status: "failed", error: errorMessage(error) }); }
	}
	// Without an image of its own, the post's cover is its first video's thumbnail,
	// else (for a quote kept as a card) the quoted post's image or video thumbnail.
	// The thumbnail is downloaded with the images; on failure the cover uses its URL.
	const hasImage = (quoted: boolean): boolean => post.media.some((item) => item.kind === "image" && Boolean(item.quoted) === quoted);
	const firstVideo = (quoted: boolean): MediaResult | undefined => items.find((item) => item.kind === "video" && Boolean(item.quoted) === quoted && item.thumbnailUrl);
	const video = !settings.downloadImages || hasImage(false) ? undefined : firstVideo(false) ?? (hasImage(true) ? undefined : firstVideo(true));
	if (video?.thumbnailUrl) {
		try {
			const url = mediaUrl(video.thumbnailUrl);
			const response = await request(url);
			if (response.status >= 400) throw new Error(`Media server returned ${response.status}`);
			const type = Object.entries(response.headers).find(([name]) => name.toLowerCase() === "content-type")?.[1] || "";
			const ext = extension({ kind: "image", sourceUrl: url, index: video.index }, type, url);
			if (!response.arrayBuffer.byteLength) throw new Error("Media response is empty");
			await ensureFolder(folder);
			video.thumbnailPath = (await saveFile(vault, `${folder}/post_${post.id}_video_${video.index}_thumb`, ext, response.arrayBuffer, replaceable, createdFiles)).path;
		} catch { /* The cover falls back to the thumbnail URL. */ }
	}
	return { items, createdFiles };
}

// Profile pictures are shown remotely (not downloaded). X's default "_normal"
// file is 48px; request the 400px version so it stays sharp on high-DPI screens.
export function avatarUrl(value: string): string {
	return value.replace(/_(?:normal|bigger|mini|200x200)(\.[A-Za-z]+)$/, "_400x400$1");
}
