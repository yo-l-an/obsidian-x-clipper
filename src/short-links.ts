// X shortens every link to t.co. The post APIs usually return the full URLs, but
// some can remain (e.g. the end of long posts from the fallback API). Resolving
// them contacts t.co, so the plugin only does it with the user's approval.
import type { PostData } from "./types";

const SHORT_LINK = /https?:\/\/t\.co\/[A-Za-z0-9]+/g;
const MAX_LINKS = 25;

export type ShortLinkMode = "ask" | "always" | "never";

export function findShortLinks(post: PostData): string[] {
	const text = [post.text, post.quoteText || "", post.authorDescription || ""].join("\n");
	return [...new Set(text.match(SHORT_LINK) || [])].slice(0, MAX_LINKS);
}

function decodeEntities(value: string): string {
	return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function destination(value: string | undefined): string | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(decodeEntities(value.trim()));
		return ["https:", "http:"].includes(url.protocol) && url.hostname !== "t.co" && !url.username && !url.password ? url.href : undefined;
	} catch { return undefined; }
}

export type ShortLinkResponse = { status: number; headers: Record<string, string>; text: string };
export type ShortLinkRequest = (url: string) => Promise<ShortLinkResponse>;

// t.co answers browsers with a small page whose refresh tag and title hold the
// destination (and other clients with a redirect). Only that reply is read; the
// destination site itself is never requested.
export function shortLinkTarget(response: ShortLinkResponse): string | undefined {
	const location = Object.entries(response.headers || {}).find(([name]) => name.toLowerCase() === "location")?.[1];
	if (response.status >= 300 && response.status < 400) return destination(location);
	if (response.status >= 400 || typeof response.text !== "string") return undefined;
	const refresh = response.text.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*?url=([^"'>\s]+)/i);
	const title = response.text.match(/<title>\s*(https?:\/\/[^<\s]+)\s*<\/title>/i);
	return destination(refresh?.[1]) || destination(title?.[1]);
}

export async function expandShortLinks(post: PostData, links: string[], request: ShortLinkRequest): Promise<{ post: PostData; expanded: number }> {
	const targets = new Map<string, string>();
	for (const link of links) {
		try {
			const target = shortLinkTarget(await request(link));
			if (target) targets.set(link, target);
		} catch { /* Keep this t.co link. */ }
	}
	if (!targets.size) return { post, expanded: 0 };
	const replace = (text: string | undefined): string | undefined => text?.replace(SHORT_LINK, (link) => targets.get(link) || link);
	return {
		post: {
			...post, text: replace(post.text) as string,
			...(post.quoteText ? { quoteText: replace(post.quoteText) } : {}),
			...(post.authorDescription ? { authorDescription: replace(post.authorDescription) } : {}),
		},
		expanded: targets.size,
	};
}
