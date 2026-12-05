// Which saved posts "Update saved posts" rewrites. Every part is optional; an
// empty filter matches every note.
import { normalizeTags } from "./constants";

export type DateField = "saved" | "posted";
export interface UpdateFilter {
	dateField: DateField;
	// Times in milliseconds; a bound that is not set does not limit.
	from?: number;
	until?: number;
	// Notes with any of these tags (a tag also matches its nested tags).
	tags: string[];
	// Notes of posts by any of these authors (handles, "@" optional).
	authors: string[];
	// Notes with this property; with a value, notes whose property contains it.
	property: string;
	value: string;
	includeQuoted: boolean;
}
export const EMPTY_FILTER: UpdateFilter = { dateField: "saved", tags: [], authors: [], property: "", value: "", includeQuoted: true };

// What a filter looks at in a note.
export interface NoteFacts {
	quoted: boolean;
	// date_saved, else the file's creation time; date_posted when the note has it.
	saved?: number;
	posted?: number;
	tags: string[];
	// The post author's handle: author_handle, else the one in the post link.
	author?: string;
	properties: Record<string, unknown>;
}

// A handle as typed or stored: without "@", lowercase.
export function bareHandle(value: string): string {
	return value.trim().replace(/^[@\uff20]/, "").toLowerCase();
}

// A note's date property as a time, or undefined when it has none.
export function propertyTime(value: unknown): number | undefined {
	const time = typeof value === "string" && value.trim() ? new Date(value).getTime() : value instanceof Date ? value.getTime() : NaN;
	return Number.isNaN(time) ? undefined : time;
}

// A property value as text, for "contains": lists are joined, objects ignored.
function propertyText(value: unknown): string {
	if (Array.isArray(value)) return value.map(propertyText).join(" ");
	return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

export function matchesFilter(note: NoteFacts, filter: UpdateFilter): boolean {
	if (note.quoted && !filter.includeQuoted) return false;
	if (filter.from !== undefined || filter.until !== undefined) {
		const time = filter.dateField === "saved" ? note.saved : note.posted;
		// A note without the date cannot be placed in the range.
		if (time === undefined) return false;
		if (filter.from !== undefined && time < filter.from) return false;
		if (filter.until !== undefined && time > filter.until) return false;
	}
	const wanted = normalizeTags(filter.tags).map((tag) => tag.toLowerCase());
	if (wanted.length) {
		const tags = note.tags.map((tag) => tag.toLowerCase());
		if (!wanted.some((want) => tags.some((tag) => tag === want || tag.startsWith(`${want}/`)))) return false;
	}
	const authors = filter.authors.map(bareHandle).filter(Boolean);
	if (authors.length && !(note.author && authors.includes(bareHandle(note.author)))) return false;
	const property = filter.property.trim();
	if (property) {
		const key = Object.keys(note.properties).find((name) => name.toLowerCase() === property.toLowerCase());
		if (key === undefined) return false;
		const value = filter.value.trim().toLowerCase();
		if (value && !propertyText(note.properties[key]).toLowerCase().includes(value)) return false;
	}
	return true;
}

// What an update downloads again; off, a note keeps the files it already has.
export interface UpdateMedia { images: boolean; videos: boolean; covers: boolean }
export const REFETCH_ALL: UpdateMedia = { images: true, videos: true, covers: true };
