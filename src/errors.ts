import { errorMessage } from "./types";

// A request that never reached the server (no connection, a host that cannot be
// looked up, a timeout), as Obsidian's request reports it on desktop and mobile.
const NETWORK_ERROR = /UnknownHost|resolve host|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|ERR_CONNECTION|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|SocketTimeout|ConnectException|timed out|Failed to fetch|Network ?Error|network connection was lost|No network|offline|^No connection|SocketException|Software caused connection abort|connection abort|Connection reset|SSLException|unexpected end of stream|stream was reset/i;
export function isNetworkError(error: unknown): boolean {
	return NETWORK_ERROR.test(errorMessage(error));
}

// What an HTTP status from X's services means, for a post or a file.
function statusReason(status: number, what: "post" | "file"): string {
	if (status === 404 || status === 410) return what === "post" ? "post not found on X (deleted, private or wrong link)" : "no longer on X";
	if (status === 401 || status === 403) return what === "post" ? "post is private or protected" : "X refused access";
	if (status === 429) return "too many requests, try again later";
	if (status >= 500) return "X's service had a problem, try again later";
	return `X's service answered with error ${status}`;
}

// X answered that the post does not exist (deleted, from a private or
// suspended account, or a wrong link): not a passing problem.
export function isPostNotFound(error: unknown): boolean {
	return /^(?:(?:Post|Thread) API returned|API error) (?:404|410)\b/.test(errorMessage(error));
}

// An error in plain words, short and without technical terms, e.g. "no
// connection" or "no longer on X". Unknown errors keep their own first sentence.
export function plainReason(error: unknown): string {
	const message = errorMessage(error).replace(/\s+/g, " ").trim();
	if (!message) return "something went wrong";
	if (/in the background/i.test(message)) return "interrupted while Obsidian was in the background";
	if (isNetworkError(message) || /^Timed out$/i.test(message)) return "no connection";
	const status = message.match(/^(?:Post|Thread) API returned (\d{3})|^API error (\d{3})/);
	if (status) return statusReason(Number(status[1] ?? status[2]), "post");
	const file = message.match(/^Media server returned (\d{3})/);
	if (file) return statusReason(Number(file[1]), "file");
	if (/Download canceled/i.test(message)) return "canceled";
	if (/wrong part of the video/i.test(message)) return "the download was interrupted";
	if (/Unexpected media content type|Media response is empty|Not an image/i.test(message)) return "X sent something that is not the file";
	if (/must use HTTPS|public host/i.test(message)) return "the link is not an X file";
	if (/unused media filename/i.test(message)) return "no free file name in the attachments folder";
	if (/API response|Invalid media|different post ID/i.test(message)) return "X's service sent incomplete data";
	if (/thread does not contain this post/i.test(message)) return "the thread did not include this post";
	// Anything else, e.g. from the vault: its first sentence, kept short.
	const first = message.split(/\.\s/)[0].replace(/\.$/, "");
	return first.length > 120 ? `${first.slice(0, 117)}…` : first;
}

// A passing problem, worth trying again later: no connection, Obsidian in the
// background, too many requests, X's service down.
export function isTemporaryError(error: unknown): boolean {
	return /^(?:no connection|interrupted while|too many requests|X's service had a problem|the download was interrupted)/.test(plainReason(error));
}

// "Image 2 not downloaded: no longer on X": what went wrong (capitalized), then why.
export function noteError(what: string, error: unknown): string {
	return `${capitalize(what)}: ${plainReason(error)}`;
}
export function capitalize(text: string): string {
	return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}
