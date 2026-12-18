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
	| { kind: "quoted"; only: boolean }
	// Notes whose post is gone from X (post_unavailable) left out, or only them.
	| { kind: "unavailable"; only: boolean };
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

// Values by how many notes have them, most frequent first.
function byCount(values: Iterable<string>): string[] {
	const counts = new Map<string, number>();
	for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
	return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value);
}

// Whether a note has property `name` (any case).
export function hasProperty(note: NoteFacts, name: string): boolean {
	return Object.keys(note.properties).some((key) => key.toLowerCase() === name.toLowerCase());
}

// The property names of the saved notes, for suggestions.
export function propertyNames(notes: readonly NoteFacts[]): string[] {
	return byCount(notes.flatMap((note) => Object.keys(note.properties)));
}

// The values of property `name` (any case) in the saved notes, for suggestions:
// each item of a list on its own.
export function propertyValues(notes: readonly NoteFacts[], name: string): string[] {
	const wanted = name.trim().toLowerCase();
	if (!wanted) return [];
	return byCount(notes.flatMap((note) => {
		const key = Object.keys(note.properties).find((candidate) => candidate.toLowerCase() === wanted);
		const value = key === undefined ? undefined : note.properties[key];
		const items = Array.isArray(value) ? value.map(propertyText) : [propertyText(value)];
		return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
	}));
}

// Whether a condition limits anything yet (a line just added does not).
export function isActive(condition: Condition): boolean {
	switch (condition.kind) {
		case "date": return condition.from !== undefined || condition.until !== undefined;
		case "tags": return normalizeTags(condition.tags).length > 0;
		case "author": return condition.authors.some((author) => bareHandle(author));
		case "property": return Boolean(condition.name.trim());
		case "quoted": return true;
		case "unavailable": return true;
	}
}

// Set by a failed update when X no longer has the post (deleted, or private).
// A note not finished yet: created as soon as a clip starts, filled in as the
// clip goes, and unmarked once done (see renderNote). `pending_options`: the
// clip's choices that differ from the settings, in words (e.g. "whole thread"),
// so that finishing it later makes the same choices.
export const PENDING_PROPERTY = "pending";
export const PENDING_OPTIONS_PROPERTY = "pending_options";
export type ClipOptions = { thread?: boolean; translationFirst?: boolean };
const OPTION_WORDS = { thread: ["whole thread", "single post"], translationFirst: ["translation first", "original first"] } as const;
// The words for the choices of a clip that differ from `defaults`.
export function pendingOptions(choices: ClipOptions, defaults: ClipOptions): string[] {
	return (Object.keys(OPTION_WORDS) as Array<keyof ClipOptions>).flatMap((key) => {
		const value = choices[key];
		return value === undefined || value === defaults[key] ? [] : [OPTION_WORDS[key][value ? 0 : 1]];
	});
}
// A pending note's choices, read back from its pending_options property.
export function readPendingOptions(properties: Record<string, unknown>): ClipOptions {
	const key = Object.keys(properties).find((name) => name.toLowerCase() === PENDING_OPTIONS_PROPERTY);
	const value: unknown = key === undefined ? undefined : properties[key];
	const words = (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string").map((item) => item.trim().toLowerCase());
	const options: ClipOptions = {};
	for (const name of Object.keys(OPTION_WORDS) as Array<keyof ClipOptions>) {
		if (words.includes(OPTION_WORDS[name][0])) options[name] = true;
		else if (words.includes(OPTION_WORDS[name][1])) options[name] = false;
	}
	return options;
}
export function isPending(note: NoteFacts): boolean {
	return isTrue(note.properties, PENDING_PROPERTY);
}
// Whether a note's property (any case) is true.
export function isTrue(properties: Record<string, unknown>, property: string): boolean {
	const key = Object.keys(properties).find((name) => name.toLowerCase() === property);
	const value = key === undefined ? undefined : properties[key];
	return value === true || (typeof value === "string" && value.trim().toLowerCase() === "true");
}

export const UNAVAILABLE_PROPERTY = "post_unavailable";
export function isUnavailable(note: NoteFacts): boolean {
	return isTrue(note.properties, UNAVAILABLE_PROPERTY);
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
		case "unavailable": return isUnavailable(note) === condition.only;
	}
}

export function matchesAll(note: NoteFacts, conditions: readonly Condition[]): boolean {
	return conditions.every((condition) => matchesCondition(note, condition));
}

// What an update downloads again; off, a note keeps the files it already has.
// `missing`: keep every file the notes have and download only the missing ones
// (Retry failed downloads); the three kinds are then ignored.
export interface UpdateMedia { images: boolean; videos: boolean; covers: boolean; missing?: boolean }
export const REFETCH_ALL: UpdateMedia = { images: true, videos: true, covers: true };
