// obsidian://x-clipper?url=<encoded post URL>[&tags=a%20b][&open=true]
// Lets share sheets and automation apps (e.g. Android) clip without the dialog.
// Idea from https://github.com/lucassynnott/x-clipper (MIT).
import { parsePostUrl } from "./post-source";

export interface ProtocolClip { url: string; tags: string; open?: boolean; }

// Shared text often wraps the link in prose ("Worth reading https://x.com/...").
export function protocolPostUrl(params: Record<string, string | undefined>): string | null {
	for (const value of [params.url, params.text]) {
		for (const candidate of value?.match(/https?:\/\/[^\s<>"]+/gi) || []) {
			const url = candidate.replace(/[)\].,;:!?'»]+$/, "");
			if (parsePostUrl(url)) return url;
		}
	}
	return null;
}

export function parseProtocolClip(params: Record<string, string | undefined>): ProtocolClip | null {
	const url = protocolPostUrl(params);
	if (!url) return null;
	const open = params.open?.toLowerCase();
	return {
		url, tags: (params.tags || "").replace(/,/g, " ").trim(),
		...(open === "true" || open === "1" ? { open: true } : open === "false" || open === "0" ? { open: false } : {}),
	};
}
