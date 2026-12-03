export interface PostReference { screenName: string; statusId: string; }
export interface SourceMedia {
	kind: "image" | "video";
	sourceUrl: string;
	index: number;
	width?: number;
	height?: number;
}
export interface PostData {
	id: string;
	url: string;
	authorName: string;
	authorScreenName: string;
	authorUrl: string;
	text: string;
	media: SourceMedia[];
	/** Set for X Articles: the article headline. */
	articleTitle?: string;
	/** True when text is already safe Markdown (converted X Article content). */
	textIsMarkdown?: boolean;
}
export interface MediaResult extends SourceMedia {
	status: "downloaded" | "skipped" | "failed";
	localPath?: string;
	error?: string;
}
export interface NoteData {
	post: PostData;
	media: MediaResult[];
	manualTags: string[];
	autoTags: string[];
	savedAt: Date;
}
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
