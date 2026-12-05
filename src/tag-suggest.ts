import { AbstractInputSuggest, getAllTags, parseFrontMatterTags } from "obsidian";
import { isValidTag, normalizeTags } from "./constants";
import type { App, TFile } from "obsidian";

// The vault's tags (without "#"), most used first.
export function vaultTags(app: App): string[] {
	const counts = new Map<string, { tag: string; count: number }>();
	for (const file of app.vault.getMarkdownFiles()) {
		const cache = app.metadataCache.getFileCache(file);
		for (const raw of cache ? getAllTags(cache) ?? [] : []) {
			const tag = raw.replace(/^#/, "");
			const key = tag.toLowerCase();
			const entry = counts.get(key);
			if (entry) entry.count++; else counts.set(key, { tag, count: 1 });
		}
	}
	return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).map((entry) => entry.tag);
}

// The tags of the latest notes in the posts folder (its own notes; quoted posts
// are in a subfolder), newest note first. Read from the notes, so they survive
// a reset of the plugin's settings.
export const RECENT_NOTES = 5;
export function recentNoteTags(app: App, postsFolder: string, notes = RECENT_NOTES): string[] {
	const parent = postsFolder || "/";
	// When a note was saved: its date_saved property, else when its file was created.
	const savedAt = (file: TFile): number => {
		const saved = app.metadataCache.getFileCache(file)?.frontmatter?.date_saved as unknown;
		const time = typeof saved === "string" || saved instanceof Date ? new Date(saved).getTime() : NaN;
		return Number.isNaN(time) ? file.stat?.ctime ?? 0 : time;
	};
	const latest = app.vault.getMarkdownFiles().filter((file) => file.parent?.path === parent)
		.map((file) => ({ file, time: savedAt(file) })).sort((a, b) => b.time - a.time).slice(0, notes).map((entry) => entry.file);
	const tags = latest.flatMap((file) => parseFrontMatterTags(app.metadataCache.getFileCache(file)?.frontmatter ?? null) ?? []);
	return normalizeTags(tags).filter(isValidTag);
}

// The space-separated word around the caret in a tags field.
function wordAtCaret(input: HTMLInputElement): { start: number; end: number; word: string } {
	const value = input.value;
	const caret = input.selectionStart ?? value.length;
	const start = value.lastIndexOf(" ", caret - 1) + 1;
	const next = value.indexOf(" ", caret);
	const end = next < 0 ? value.length : next;
	return { start, end, word: value.slice(start, end) };
}

// Suggests words while typing in a space-separated field: the word being typed
// is completed, as `mark` + word; words already in the field are left out.
// Words that start with the typed text come first, then ones containing it.
export class WordSuggest extends AbstractInputSuggest<string> {
	private words?: string[];
	// While suggestions show, Enter picks one (the field's own Enter waits).
	private showing = false;
	get isShowing(): boolean { return this.showing; }
	open(): void { super.open(); this.showing = true; }
	close(): void { super.close(); this.showing = false; }
	// `list` gives the words (read once, when first needed); `marks` matches the
	// mark a typed word may start with.
	constructor(app: App, private readonly input: HTMLInputElement, private readonly list: () => string[], private readonly mark: string, private readonly marks: RegExp, private readonly onPick: (value: string) => void) {
		super(app, input);
		this.limit = 20;
	}
	protected getSuggestions(): string[] {
		const bare = (word: string): string => word.replace(this.marks, "").toLowerCase();
		const { start, end, word } = wordAtCaret(this.input);
		const query = bare(word);
		if (!query) return [];
		this.words ??= this.list();
		const value = this.input.value;
		const others = new Set(`${value.slice(0, start)} ${value.slice(end)}`.split(/\s+/).map(bare));
		const candidates = this.words.filter((item) => !others.has(item.toLowerCase()) && item.toLowerCase() !== query);
		return [
			...candidates.filter((item) => item.toLowerCase().startsWith(query)),
			...candidates.filter((item) => !item.toLowerCase().startsWith(query) && item.toLowerCase().includes(query)),
		];
	}
	renderSuggestion(item: string, el: HTMLElement): void { el.setText(`${this.mark}${item}`); }
	selectSuggestion(item: string): void {
		const { start, end } = wordAtCaret(this.input);
		const value = this.input.value;
		const after = value.slice(end).replace(/^ */, "");
		const next = `${value.slice(0, start)}${this.mark}${item} ${after}`;
		this.input.value = next;
		const caret = start + this.mark.length + item.length + 1;
		this.input.setSelectionRange(caret, caret);
		this.onPick(next);
		this.close();
	}
}

// Suggests the vault's existing tags while typing in a tags field.
export class TagSuggest extends WordSuggest {
	constructor(app: App, input: HTMLInputElement, onPick: (value: string) => void) {
		super(app, input, () => vaultTags(app), "#", /^[#\uff03]/, onPick);
	}
}
