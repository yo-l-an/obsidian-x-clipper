// obsidian://x-clipper?url=<encoded post URL>[&tags=a%20b][&open=true][&thread=true]
// Lets share sheets and automation apps (e.g. Android) clip without the dialog.
// Idea from https://github.com/lucassynnott/x-clipper (MIT).
import { parsePostUrl, withScheme } from "./post-source";

export interface ProtocolClip { url: string; tags: string; open?: boolean; thread?: boolean; }

// Shared text often wraps the link in prose ("Worth reading https://x.com/...").
export function protocolPostUrl(params: Record<string, string | undefined>): string | null {
	for (const value of [params.url, params.text]) {
		// Also links shared without "https://" ("x.com/…", "www.twitter.com/…").
		for (const candidate of value?.match(/(?:https?:\/\/|\b(?:www\.|mobile\.|m\.)?(?:x|twitter)\.com\/)[^\s<>"]+/gi) || []) {
			const url = withScheme(candidate.replace(/[)\].,;:!?'»]+$/, ""));
			if (parsePostUrl(url)) return url;
		}
	}
	return null;
}

export function parseProtocolClip(params: Record<string, string | undefined>): ProtocolClip | null {
	const url = protocolPostUrl(params);
	if (!url) return null;
	const flag = (value: string | undefined): boolean | undefined => {
		const text = value?.toLowerCase();
		return text === "true" || text === "1" ? true : text === "false" || text === "0" ? false : undefined;
	};
	const open = flag(params.open), thread = flag(params.thread);
	return {
		url, tags: (params.tags || "").replace(/,/g, " ").trim(),
		...(open === undefined ? {} : { open }), ...(thread === undefined ? {} : { thread }),
	};
}
