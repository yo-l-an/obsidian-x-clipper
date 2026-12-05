export interface PostReference { screenName: string; statusId: string; }
export interface SourceMedia {
	kind: "image" | "video";
	sourceUrl: string;
	index: number;
	width?: number;
	height?: number;
	/** Media of the quoted post, shown inside [quote_block] rather than [media]. */
	quoted?: boolean;
	/** X Article media placed inside the article text rather than in [media]. */
	inline?: boolean;
	/** X Article cover image, shown by [article_cover] (in [media] if the template lacks it). */
	cover?: boolean;
	/** Still image X shows for a video; used as the note's cover when it has no image. */
	thumbnailUrl?: string;
}
export interface LinkPreview { url: string; title?: string; domain?: string; imageUrl?: string; }
export interface PollChoice { label: string; votes?: number; percentage?: number; }
export interface Poll { choices: PollChoice[]; totalVotes?: number; endsAt?: Date; }
export interface PostData {
	id: string;
	url: string;
	authorName: string;
	authorScreenName: string;
	authorUrl: string;
	authorId?: string;
	quoteAuthorId?: string;
	text: string;
	media: SourceMedia[];
	/** Set for X Articles: the article headline. */
	articleTitle?: string;
	/** True when text is already safe Markdown (converted X Article content). */
	textIsMarkdown?: boolean;
	/** Optional metadata; absent when the API does not provide it. */
	postedAt?: Date;
	likes?: number;
	reposts?: number;
	replies?: number;
	quotes?: number;
	bookmarks?: number;
	views?: number;
	lang?: string;
	replyTo?: string;
	replyToUrl?: string;
	quoteUrl?: string;
	quoteAuthorName?: string;
	quoteAuthorScreenName?: string;
	quoteAuthorAvatarUrl?: string;
	quoteText?: string;
	/** Headline when the quoted post is an X Article. */
	quoteArticleTitle?: string;
	communityNote?: string;
	/** Link preview card X shows under the post (FxTwitter only). */
	linkPreview?: LinkPreview;
	authorAvatarUrl?: string;
	authorDescription?: string;
	authorFollowers?: number;
	poll?: Poll;
	/** X's translation of the text (FxTwitter, when a translation language is asked). */
	translation?: Translation;
}
export interface Translation { text: string; /** Language of the original, e.g. "es". */ sourceLang?: string; targetLang?: string; }
export interface MediaResult extends SourceMedia {
	status: "downloaded" | "skipped" | "failed";
	localPath?: string;
	error?: string;
}
// A later post of a thread; `quoteNote` is the vault path of its quoted post's note.
export interface ThreadPost { post: PostData; media: MediaResult[]; quoteNote?: string; }
export interface NoteData {
	post: PostData;
	media: MediaResult[];
	// Vault path of the quoted post's own note, embedded in place of the quote card.
	quoteNote?: string;
	// The quoted note's cover, used by [cover] when this post has no image of its own.
	quoteCover?: string;
	// The downloaded still image (video thumbnail or link preview) that [cover] uses.
	coverPath?: string;
	// The rest of the author's thread, after `post` (its first post), in order.
	thread?: ThreadPost[];
	manualTags: string[];
	autoTags: string[];
	savedAt: Date;
}
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
