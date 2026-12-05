// Which saved posts "Update saved posts" rewrites: a list of conditions, added
// one by one in its dialog. A note must match every condition; no condition
// matches every note, and an empty one (no tags typed yet...) does not limit.
import { normalizeTags } from "./constants";

export type DateField = "saved" | "posted";
export type Condition =
	// Times in milliseconds; a bound that is not set does not limit.
	| { kind: "date"; field: DateField; from?: number; until?: number }
	// Any of these tags (a tag also matches its nested tags).
	| { kind: "tags"; tags: string[] }
	// Posts by any of these authors (handles, "@" optional).
	| { kind: "author"; authors: string[] }
	// Notes with this property; with a value, notes whose property contains it.
	| { kind: "property"; name: string; value: string }
	// Quoted posts' notes (in the "quoted" folder) left out, or only them.
	| { kind: "quoted"; only: boolean };
export type ConditionKind = Condition["kind"];

// What a condition looks at in a note.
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
	return value.trim().replace(/^[@＠]/, "").toLowerCase();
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

// Whether a condition limits anything yet (a line just added does not).
export function isActive(condition: Condition): boolean {
	switch (condition.kind) {
		case "date": return condition.from !== undefined || condition.until !== undefined;
		case "tags": return normalizeTags(condition.tags).length > 0;
		case "author": return condition.authors.some((author) => bareHandle(author));
		case "property": return Boolean(condition.name.trim());
		case "quoted": return true;
	}
}

export function matchesCondition(note: NoteFacts, condition: Condition): boolean {
	if (!isActive(condition)) return true;
	switch (condition.kind) {
		case "date": {
			const time = condition.field === "saved" ? note.saved : note.posted;
			// A note without the date cannot be placed in the range.
			if (time === undefined) return false;
			return (condition.from === undefined || time >= condition.from) && (condition.until === undefined || time <= condition.until);
		}
		case "tags": {
			const wanted = normalizeTags(condition.tags).map((tag) => tag.toLowerCase());
			const tags = note.tags.map((tag) => tag.toLowerCase());
			return wanted.some((want) => tags.some((tag) => tag === want || tag.startsWith(`${want}/`)));
		}
		case "author": {
			const authors = condition.authors.map(bareHandle).filter(Boolean);
			return Boolean(note.author) && authors.includes(bareHandle(note.author ?? ""));
		}
		case "property": {
			const key = Object.keys(note.properties).find((name) => name.toLowerCase() === condition.name.trim().toLowerCase());
			if (key === undefined) return false;
			const value = condition.value.trim().toLowerCase();
			return !value || propertyText(note.properties[key]).toLowerCase().includes(value);
		}
		case "quoted": return note.quoted === condition.only;
	}
}

export function matchesAll(note: NoteFacts, conditions: readonly Condition[]): boolean {
	return conditions.every((condition) => matchesCondition(note, condition));
}

// What an update downloads again; off, a note keeps the files it already has.
export interface UpdateMedia { images: boolean; videos: boolean; covers: boolean }
export const REFETCH_ALL: UpdateMedia = { images: true, videos: true, covers: true };
