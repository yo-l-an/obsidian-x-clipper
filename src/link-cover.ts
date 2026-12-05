// A post that shares a link gets the link's preview image as its cover. X's card
// (from FxTwitter) has it when the API returns one; otherwise it is read from the
// linked page's Open Graph (or Twitter card) tags, as X itself does.
import type { LinkPreview, PostData } from "./types";

export type PageResponse = { status: number; headers: Record<string, string>; text: string };
export type PageRequest = (url: string) => Promise<PageResponse>;

// A page that does not answer within this time gives no cover.
export const PAGE_TIMEOUT_MS = 15000;
// The tags are in the page's head; a huge page is not searched to its end.
const HEAD_CHARS = 512 * 1024;
const IMAGE_KEYS = ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"];

function decodeEntities(value: string): string {
	return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0*39;|&#x0*27;/gi, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

// A URL on a public web host: no credentials or port, and not a local name or an
// IP address (a link must not make the app reach into the local network).
export function webUrl(value: string, base?: string, protocols: readonly string[] = ["https:"]): string | undefined {
	try {
		const url = new URL(decodeEntities(value.trim()), base);
		const host = url.hostname.toLowerCase();
		if (!protocols.includes(url.protocol) || url.username || url.password || url.port) return undefined;
		if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host) || /(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(host)) return undefined;
		return url.href;
	} catch { return undefined; }
}

// X's own links (other posts, profiles, t.co) have no preview of their own.
function isXHost(host: string): boolean {
	return ["x.com", "twitter.com", "t.co"].some((domain) => host === domain || host.endsWith(`.${domain}`));
}

// The link whose preview X shows: the card's, else the first link in the post.
export function sharedLink(post: PostData): string | undefined {
	const candidates = [post.linkPreview?.url, ...(post.text.match(/https?:\/\/[^\s<>()"'[\]]+/g) ?? []).map((link) => link.replace(/[.,;:!?]+$/, ""))];
	for (const candidate of candidates) {
		const url = candidate ? webUrl(candidate, undefined, ["https:", "http:"]) : undefined;
		if (url && !isXHost(new URL(url).hostname.toLowerCase())) return url;
	}
	return undefined;
}

// The preview image named by a page's <meta> tags, as an absolute https URL.
export function pageImage(html: string, pageUrl: string): string | undefined {
	const found = new Map<string, string>();
	const tags = /<meta\b[^>]*>/gi;
	const head = html.slice(0, HEAD_CHARS);
	for (let tag = tags.exec(head); tag; tag = tags.exec(head)) {
		const attributes = new Map<string, string>();
		const attribute = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
		for (let match = attribute.exec(tag[0]); match; match = attribute.exec(tag[0])) attributes.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4]);
		const key = (attributes.get("property") ?? attributes.get("name") ?? "").toLowerCase();
		const content = attributes.get("content");
		if (content && IMAGE_KEYS.includes(key) && !found.has(key)) found.set(key, content);
	}
	for (const key of IMAGE_KEYS) {
		const image = found.get(key);
		const url = image ? webUrl(image, pageUrl) : undefined;
		if (url) return url;
	}
	return undefined;
}

function header(headers: Record<string, string>, name: string): string {
	return Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1] || "";
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Timed out")), ms); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// The post's link preview with an image read from the linked page, or undefined
// when the post shares no link or its page names no image (or cannot be read).
export async function fetchLinkPreview(post: PostData, request: PageRequest, timeout = PAGE_TIMEOUT_MS): Promise<LinkPreview | undefined> {
	const page = sharedLink(post);
	if (!page) return undefined;
	// An http link is read over https first: phones can refuse plain http.
	const secure = page.startsWith("http:") ? `https:${page.slice(5)}` : undefined;
	for (const url of secure ? [secure, page] : [page]) {
		try {
			const response = await withTimeout(request(url), timeout);
			const type = header(response.headers, "content-type").toLowerCase();
			if (response.status >= 400 || (type && !/html|xml/.test(type)) || typeof response.text !== "string") continue;
			const imageUrl = pageImage(response.text, url);
			return imageUrl ? { ...(post.linkPreview?.url === page ? post.linkPreview : { url: page }), imageUrl } : undefined;
		} catch { /* Try the next address. */ }
	}
	return undefined;
}
