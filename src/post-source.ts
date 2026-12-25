import { record } from "./constants";
import { avatarUrl } from "./media";
import { articleCoverUrl, articleMedia, articleTitle, articleToMarkdown, inlineMediaUrls } from "./article";
import { webUrl } from "./link-cover";
import { isNetworkError } from "./errors";
import { errorMessage, type LinkPreview, type Poll, type PostData, type PostReference, type SourceMedia, type Translation } from "./types";

const POST_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "m.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com", "m.twitter.com"]);
// A pasted link with its "https://" added when it was left out
// ("x.com/…", "www.x.com/…", "twitter.com/…").
export function withScheme(input: string): string {
	const text = input.trim().replace(/^\/\//, "");
	return /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^(?:www\.|mobile\.|m\.)?(?:x|twitter)\.com(?:[/:]|$)/i.test(text) ? text : `https://${text}`;
}
export function parsePostUrl(input: string): PostReference | null {
	try {
		const url = new URL(withScheme(input));
		if (!["https:", "http:"].includes(url.protocol) || !POST_HOSTS.has(url.hostname) || url.username || url.password || url.port) return null;
		// x.com/<user>/article/<id> uses the post ID like a status link; x.com/i/article/<id>
		// uses an internal article ID that cannot be looked up (see postUrlError).
		const match = url.pathname.match(/^\/(?:([A-Za-z0-9_]{1,50})\/(status|article)|i\/web\/(?:status|article))\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/);
		if (!match || (match[1] === "i" && match[2] === "article")) return null;
		return { screenName: match[1] === "i" ? "" : match[1] || "", statusId: match[3] };
	} catch { return null; }
}
// Explains why a link cannot be clipped, for links that look like X links.
export function postUrlError(input: string): string {
	if (/^\s*(?:https?:\/\/)?(?:[a-z]+\.)?(?:x|twitter)\.com\/i\/article\/\d+/i.test(input)) {
		return "This is an X Article link (x.com/i/article/…), which cannot be looked up. Open the article on X and copy the link of the post that published it (x.com/<user>/status/… or x.com/<user>/article/…).";
	}
	return "Enter a valid X/Twitter post URL.";
}
// Reads one or more post links separated by spaces, commas or line breaks. Repeated
// posts are kept once. Throws on the first link that cannot be clipped.
export function parsePostUrls(input: string): string[] {
	const links = input.split(/[\s,]+/).filter(Boolean);
	if (!links.length) throw new Error(postUrlError(""));
	const seen = new Set<string>();
	const urls: string[] = [];
	for (const link of links) {
		const reference = parsePostUrl(link);
		if (!reference) throw new Error(links.length > 1 ? `${postUrlError(link)} (${link})` : postUrlError(link));
		if (seen.has(reference.statusId)) continue;
		seen.add(reference.statusId);
		urls.push(withScheme(link));
	}
	return urls;
}
function list(value: unknown): unknown[] {
	if (value === undefined || value === null) return [];
	if (!Array.isArray(value)) throw new Error("Invalid media list in API response");
	return value;
}
// pbs.twimg.com serves a downscaled copy unless the original size is requested.
export function originalImageUrl(value: string): string {
	try {
		const url = new URL(value);
		if (url.hostname !== "pbs.twimg.com" || !url.pathname.startsWith("/media/")) return value;
		const ext = url.pathname.match(/\.(jpe?g|png|webp)$/i);
		if (ext) { url.pathname = url.pathname.slice(0, -ext[0].length); url.searchParams.set("format", ext[1].toLowerCase() === "jpeg" ? "jpg" : ext[1].toLowerCase()); }
		if (!url.searchParams.get("format")) return value;
		url.searchParams.set("name", "orig");
		return url.href;
	} catch { return value; }
}
// Use the highest-bitrate MP4 when the API lists the available encodings.
export function bestVideoUrl(fallback: string, variants: unknown): string {
	if (!Array.isArray(variants)) return fallback;
	const best = variants.map(record)
		.filter((variant) => typeof variant.url === "string" && (variant.content_type === "video/mp4" || /\.mp4(?:$|\?)/.test(variant.url)))
		.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
	return typeof best?.url === "string" ? best.url : fallback;
}
function fxMedia(post: Record<string, unknown>): SourceMedia[] {
	const media = record(post.media);
	if (Array.isArray(media.all) && media.all.length) return media.all.map((item) => mediaItem(item));
	return [...list(media.photos).map((item) => mediaItem(item, "image")), ...list(media.videos).map((item) => mediaItem(item, "video"))];
}
function poll(value: unknown): Poll | undefined {
	const raw = record(value);
	const choices = Array.isArray(raw.choices) ? raw.choices.map(record).filter((choice) => typeof choice.label === "string" && choice.label.trim()) : [];
	if (!choices.length) return undefined;
	const ends = typeof raw.ends_at === "string" ? new Date(raw.ends_at) : undefined;
	return defined({
		choices: choices.map((choice) => defined({
			label: (choice.label as string).trim(), votes: count(choice.count),
			percentage: typeof choice.percentage === "number" && Number.isFinite(choice.percentage) ? choice.percentage : undefined,
		}) as Poll["choices"][number]),
		totalVotes: count(raw.total_votes), endsAt: ends && !Number.isNaN(ends.getTime()) ? ends : undefined,
	}) as Poll;
}
function mediaItem(value: unknown, kind?: SourceMedia["kind"]): SourceMedia {
	const item = record(value);
	const type = kind || (item.type === "photo" || item.type === "image" ? "image" : item.type === "video" || item.type === "gif" ? "video" : undefined);
	if (!type || typeof item.url !== "string" || !item.url) throw new Error("Invalid media item in API response");
	const size = record(item.size);
	const width = item.width ?? size.width;
	const height = item.height ?? size.height;
	const dimension = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 1000000;
	const thumbnail = type === "video" ? twimgUrl(item.thumbnail_url) : undefined;
	return {
		kind: type, sourceUrl: type === "image" ? originalImageUrl(item.url) : bestVideoUrl(item.url, item.variants), index: 0,
		...(dimension(width) && dimension(height) ? { width, height } : {}),
		...(thumbnail ? { thumbnailUrl: thumbnail } : {}),
	};
}
// The shared link can be plain http (X keeps the link as posted).
function linkPreview(value: unknown): LinkPreview | undefined {
	const card = record(value);
	const url = typeof card.url === "string" ? webUrl(card.url, undefined, ["https:", "http:"]) : undefined;
	if (!url) return undefined;
	return defined({ url, title: text(card.title), domain: text(card.domain), imageUrl: twimgUrl(record(card.image).url) }) as LinkPreview;
}
function twimgUrl(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && (url.hostname === "twimg.com" || url.hostname.endsWith(".twimg.com")) ? url.href : undefined;
	} catch { return undefined; }
}
function count(value: unknown): number | undefined {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
function text(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
// X user IDs never change, unlike handles; x.com/i/user/<id> opens the current profile.
export function userId(value: unknown): string | undefined {
	const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
	return typeof id === "string" && /^\d{1,25}$/.test(id) ? id : undefined;
}
export function profileUrl(id: string | undefined, screenName: string | undefined): string {
	return id ? `https://x.com/i/user/${id}` : screenName ? `https://x.com/${screenName}` : "";
}

function handle(value: unknown): string | undefined {
	return typeof value === "string" && /^[A-Za-z0-9_]{1,50}$/.test(value) ? value : undefined;
}
function httpsUrl(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined; }
	catch { return undefined; }
}
function postedAt(epochSeconds: unknown, display: unknown): Date | undefined {
	const date = typeof epochSeconds === "number" && Number.isFinite(epochSeconds) && epochSeconds > 0 ? new Date(epochSeconds * 1000)
		: typeof display === "string" ? new Date(display) : undefined;
	return date && !Number.isNaN(date.getTime()) ? date : undefined;
}
function canonicalPostUrl(value: unknown): string | undefined {
	const url = typeof value === "string" ? value : undefined;
	const ref = url ? parsePostUrl(url) : null;
	return ref ? `https://x.com/${ref.screenName || "i"}/status/${ref.statusId}` : undefined;
}
// Drop undefined entries so absent metadata never appears as an explicit key.
function defined<T extends object>(value: T): Partial<T> {
	return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}

// The text of a post that is an X Article is just a t.co link to it.
function stripShortLinks(value: unknown): unknown {
	return typeof value === "string" ? value.replace(/\s*https?:\/\/t\.co\/\w+/g, "").trim() : value;
}
function quoteArticle(quote: Record<string, unknown>): { title?: string; preview?: string } {
	const article = record(quote.article);
	return defined({ title: articleTitle(article) || undefined, preview: text(article.preview_text) });
}

// Optional fields that FxTwitter and vxTwitter return beyond the post text.
function postMetadata(post: Record<string, unknown>, provider: "fx" | "vx"): Partial<PostData> {
	if (provider === "vx") {
		const quote = canonicalPostUrl(post.qrtURL);
		const replyTo = handle(post.replyingTo);
		const replyId = typeof post.replyingToID === "string" && /^\d+$/.test(post.replyingToID) ? post.replyingToID : undefined;
		return defined({
			postedAt: postedAt(post.date_epoch, post.date), likes: count(post.likes), reposts: count(post.retweets), replies: count(post.replies),
			lang: text(post.lang), replyTo, replyToUrl: replyId ? `https://x.com/${replyTo || "i"}/status/${replyId}` : undefined,
			quoteUrl: quote, communityNote: text(post.communityNote), authorAvatarUrl: httpsUrl(typeof post.user_profile_image_url === "string" ? avatarUrl(post.user_profile_image_url) : undefined),
		});
	}
	const author = record(post.author);
	const quote = post.quote && typeof post.quote === "object" ? record(post.quote) : undefined;
	const quoteAuthor = record(quote?.author);
	const replyTo = handle(post.replying_to);
	const replyId = typeof post.replying_to_status === "string" && /^\d+$/.test(post.replying_to_status) ? post.replying_to_status : undefined;
	const note = post.community_note;
	return defined({
		postedAt: postedAt(post.created_timestamp, post.created_at),
		likes: count(post.likes), reposts: count(post.retweets ?? post.reposts), replies: count(post.replies), quotes: count(post.quotes),
		bookmarks: count(post.bookmarks), views: count(post.views), lang: text(post.lang),
		replyTo, replyToUrl: replyId ? `https://x.com/${replyTo || "i"}/status/${replyId}` : undefined,
		quoteUrl: quote ? canonicalPostUrl(quote.url) ?? (typeof quote.id === "string" && /^\d+$/.test(quote.id) ? `https://x.com/${handle(quoteAuthor.screen_name) || "i"}/status/${quote.id}` : undefined) : undefined,
		quoteAuthorName: text(quoteAuthor.name), quoteAuthorId: userId(quoteAuthor.id), quoteAuthorScreenName: handle(quoteAuthor.screen_name), quoteAuthorAvatarUrl: httpsUrl(typeof quoteAuthor.avatar_url === "string" ? avatarUrl(quoteAuthor.avatar_url) : undefined),
		quoteText: quote ? quoteArticle(quote).preview ?? text(stripShortLinks(quote.text)) : undefined,
		quoteArticleTitle: quote ? quoteArticle(quote).title : undefined,
		communityNote: typeof note === "string" ? text(note) : text(record(note).text),
		linkPreview: linkPreview(post.card),
		authorAvatarUrl: httpsUrl(typeof author.avatar_url === "string" ? avatarUrl(author.avatar_url) : undefined), authorDescription: text(author.description), authorFollowers: count(author.followers),
		poll: poll(post.poll),
	});
}

// X's translation of a post (FxTwitter asks Grok, like X does), unless it is
// missing or the same as the original.
function translation(value: unknown, original: string): Translation | undefined {
	const raw = record(value);
	const text = typeof raw.text === "string" ? raw.text.trim() : "";
	const plain = (value: string): string => value.replace(/\s+/g, " ").trim().toLowerCase();
	if (!text || plain(text) === plain(original)) return undefined;
	const lang = (code: unknown): string | undefined => typeof code === "string" && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(code) ? code.toLowerCase() : undefined;
	const sourceLang = lang(raw.source_lang);
	const targetLang = lang(raw.target_lang);
	return { text, ...(sourceLang ? { sourceLang } : {}), ...(targetLang ? { targetLang } : {}) };
}

// A translation language as FxTwitter takes it: "fr", or a regional one like "zh-tw".
export function translationLanguage(value: string): string | undefined {
	const code = value.trim().toLowerCase().replace(/_/g, "-");
	if (/^[a-z]{2}-[a-z]{2}$/.test(code)) return code;
	const short = code.match(/^([a-z]{2})(?:-|$)/)?.[1];
	return short;
}

export function normalizePostResponse(value: unknown, provider: "fx" | "vx", reference: PostReference): PostData {
	const root = record(value);
	if (typeof root.code === "number" && root.code >= 400) throw new Error(`API error ${root.code}`);
	const post = provider === "fx" ? record(root.tweet) : root;
	let items: SourceMedia[] = provider === "vx" ? list(post.media_extended).map((item) => mediaItem(item)) : fxMedia(post);
	const article = provider === "fx" && post.article && typeof post.article === "object" ? post.article : undefined;
	const articleText = article ? articleToMarkdown(article) : "";
	if (article) {
		items = [...items, ...articleMedia(article, items.map((item) => item.sourceUrl), inlineMediaUrls(articleText)).map((item) => ({ ...item, index: 0 }))];
		const coverUrl = articleCoverUrl(article);
		items = items.map((item) => item.sourceUrl === coverUrl && !item.inline ? { ...item, cover: true } : item);
	}
	if ((post.text !== undefined && typeof post.text !== "string") || (typeof post.text !== "string" && !items.length && !articleText)) throw new Error("API response does not contain a valid post");
	// Quoted post media (FxTwitter only); invalid entries are skipped rather than failing the clip.
	if (provider === "fx" && post.quote && typeof post.quote === "object") {
		let quoted: SourceMedia[] = [];
		try { quoted = fxMedia(record(post.quote)); } catch { /* Keep the main post. */ }
		// A quoted X Article has no post media; show its cover image instead.
		const cover = record(record(post.quote).article).cover_media;
		if (!quoted.length && cover) quoted = articleMedia({ cover_media: cover }).map((item) => ({ ...item, index: 0 }));
		items = [...items, ...quoted.map((item) => ({ ...item, quoted: true }))];
	}
	const returnedId = provider === "fx" ? post.id : post.tweetID;
	if (returnedId !== undefined && returnedId !== reference.statusId) throw new Error("API returned a different post ID");
	const author = record(post.author);
	const rawHandle = provider === "fx" ? author.screen_name : post.user_screen_name;
	const handle = typeof rawHandle === "string" && /^[A-Za-z0-9_]{1,50}$/.test(rawHandle) ? rawHandle : reference.screenName;
	const rawName = provider === "fx" ? author.name : post.user_name;
	const authorId = userId(provider === "fx" ? author.id : post.user_id);
	const translated = provider === "fx" && !articleText ? translation(post.translation, typeof post.text === "string" ? post.text : "") : undefined;
	return {
		id: reference.statusId, url: `https://x.com/${handle || "i"}/status/${reference.statusId}`,
		authorName: typeof rawName === "string" && rawName.trim() ? rawName : handle || "Unknown",
		authorScreenName: handle, authorUrl: profileUrl(authorId, handle), ...(authorId ? { authorId } : {}),
		text: articleText || (typeof post.text === "string" ? post.text : ""),
		media: items.map((item, index) => ({ ...item, index: index + 1 })),
		...(articleText ? { textIsMarkdown: true } : {}),
		...(article && articleTitle(article) ? { articleTitle: articleTitle(article) } : {}),
		...(translated ? { translation: translated } : {}),
		...postMetadata(post, provider),
	};
}
const RATE_LIMIT_WAIT = 15000;
export type PostRequest = (url: string) => Promise<{ status: number; json: unknown }>;

export { isNetworkError } from "./errors";
export const NO_CONNECTION = "No connection: X's post services could not be reached";

// What to say when both services failed: no connection when neither could be
// reached, else FxTwitter's error (the main service), else vxTwitter's.
function fetchFailure(errors: { fx?: unknown; vx?: unknown }): Error {
	const all = [errors.fx, errors.vx].filter((error) => error !== undefined);
	if (all.length && all.every(isNetworkError)) return new Error(NO_CONNECTION);
	const main = errors.fx !== undefined && !isNetworkError(errors.fx) ? errors.fx : errors.vx ?? errors.fx;
	return main instanceof Error ? main : new Error(main === undefined ? "All API requests failed" : errorMessage(main));
}
// `language`: also ask FxTwitter for X's translation into it (see translationLanguage).
export async function fetchPostData(reference: PostReference, request: PostRequest, delay: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)), language?: string): Promise<PostData> {
	const errors: { fx?: unknown; vx?: unknown } = {};
	const translate = language ? translationLanguage(language) : undefined;
	for (const provider of ["fx", "vx"] as const) {
		const host = provider === "fx" ? "api.fxtwitter.com" : "api.vxtwitter.com";
		const url = `https://${host}/${reference.screenName || "i"}/status/${reference.statusId}${provider === "fx" && translate ? `/${translate}` : ""}`;
		for (let attempt = 0; attempt < 2; attempt++) {
			let transient = true;
			let limited = false;
			try {
				const response = await request(url);
				const code = record(response.json).code;
				const status = typeof code === "number" && code >= 400 ? code : response.status;
				transient = status === 408 || status === 429 || status >= 500;
				limited = status === 429;
				if (status >= 400) throw new Error(`Post API returned ${status}`);
				transient = false;
				const post = normalizePostResponse(response.json, provider, reference);
				// A translation only when one was asked for.
				if (!translate) delete post.translation;
				// Only FxTwitter translates: with vxTwitter, say why there is none.
				if (translate && provider === "vx") post.translationIssue = isNetworkError(errors.fx) ? "no connection" : "X's translation service did not answer";
				return post;
			} catch (error) {
				errors[provider] = error;
				if (!transient || attempt === 1) break;
				// Rate limited: give the service time before trying again.
				await delay(limited ? RATE_LIMIT_WAIT : 2000);
			}
		}
	}
	throw fetchFailure(errors);
}

// FxTwitter's thread endpoint lists the author's own thread around a post, oldest
// first, from any post of it. Only the IDs are used: each post is then fetched
// like a single clip. Posts by other authors are left out.
const MAX_THREAD_POSTS = 100;
export async function fetchThreadIds(reference: PostReference, request: PostRequest): Promise<string[]> {
	const response = await request(`https://api.fxtwitter.com/2/thread/${reference.statusId}`);
	const data = record(response.json);
	const code = typeof data.code === "number" ? data.code : response.status;
	if (code >= 400 || response.status >= 400) throw new Error(`Thread API returned ${code >= 400 ? code : response.status}`);
	const author = userId(record(record(data.status).author).id) ?? userId(record(data.author).id);
	const thread = Array.isArray(data.thread) ? data.thread : [];
	const ids: string[] = [];
	for (const item of thread) {
		const post = record(item);
		const id = typeof post.id === "string" && /^\d{1,25}$/.test(post.id) ? post.id : undefined;
		if (!id || ids.includes(id)) continue;
		if (author && userId(record(post.author).id) !== author) continue;
		ids.push(id);
	}
	if (!ids.includes(reference.statusId)) throw new Error("The thread does not contain this post");
	return ids.slice(0, MAX_THREAD_POSTS);
}
