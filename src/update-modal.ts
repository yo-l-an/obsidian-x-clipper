import { Menu, Modal, Setting, setIcon } from "obsidian";
import type { ButtonComponent } from "obsidian";
import type { App } from "obsidian";
import { TagSuggest, WordSuggest } from "./tag-suggest";
import { collapsibleSection } from "./section";
import { ValueSuggest } from "./value-suggest";
import { bareHandle, hasProperty, isUnavailable, matchesAll, PENDING_PROPERTY, propertyNames, propertyValues, REFETCH_ALL } from "./update-filter";
import { ERRORS_PROPERTY } from "./note-template";
import type { Condition, ConditionKind, NoteFacts, UpdateMedia } from "./update-filter";

export interface UpdateChoice<T> { notes: T[]; media: UpdateMedia }

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

// The authors of saved posts (handles as saved), most saved first.
function savedAuthors(notes: ReadonlyArray<{ facts: NoteFacts }>): string[] {
	const counts = new Map<string, { handle: string; count: number }>();
	for (const { facts } of notes) {
		if (!facts.author) continue;
		const key = bareHandle(facts.author);
		const entry = counts.get(key);
		if (entry) entry.count++; else counts.set(key, { handle: facts.author.replace(/^[@＠]/, ""), count: 1 });
	}
	return [...counts.values()].sort((a, b) => b.count - a.count || a.handle.localeCompare(b.handle)).map((entry) => entry.handle);
}

const UNAVAILABLE_TITLE = "Unavailable posts";

// The filters offered by "Add a filter", in its menu's order.
// "Pending posts" and "Posts with errors" are shortcuts for a property filter
// on the pending or errors property, offered when some notes have it.
const FILTERS: ReadonlyArray<{ title: string; icon: string; kind: ConditionKind; make: () => Condition; shortcut?: string }> = [
	{ title: "Pending posts", icon: "hourglass", kind: "property", make: () => ({ kind: "property", name: PENDING_PROPERTY, value: "" }), shortcut: PENDING_PROPERTY },
	{ title: "Posts with errors", icon: "alert-triangle", kind: "property", make: () => ({ kind: "property", name: ERRORS_PROPERTY, value: "" }), shortcut: ERRORS_PROPERTY },
	{ title: "Saved date", icon: "calendar-clock", kind: "date", make: () => ({ kind: "date", field: "saved" }) },
	{ title: "Posted date", icon: "calendar", kind: "date", make: () => ({ kind: "date", field: "posted" }) },
	{ title: "Tags", icon: "tags", kind: "tags", make: () => ({ kind: "tags", tags: [] }) },
	{ title: "Author", icon: "at-sign", kind: "author", make: () => ({ kind: "author", authors: [] }) },
	{ title: "Property", icon: "list", kind: "property", make: () => ({ kind: "property", name: "", value: "" }) },
	{ title: "Quoted posts' notes", icon: "quote", kind: "quoted", make: () => ({ kind: "quoted", only: false }) },
	{ title: UNAVAILABLE_TITLE, icon: "ban", kind: "unavailable", make: () => ({ kind: "unavailable", only: false }) },
];

// Chooses which saved posts "Update saved posts" rewrites, and what it downloads
// again, in collapsible sections: Caution (closed), Filters (lines added one by
// one; a note must match all), Media (one toggle per kind of download the
// settings enable) and Matching notes (the list), then the buttons. Resolves
// with the matching notes and the media choice, or null when canceled.
// `label` is how a note is listed (its title).
export class UpdateSavedPostsModal<T extends { facts: NoteFacts; label: string }> extends Modal {
	private chosen: UpdateChoice<T> | null = null;
	private readonly conditions: Condition[] = [];
	private readonly media: UpdateMedia = { ...REFETCH_ALL };
	private readonly refresh: () => void;
	// Whether the quoted posts' notes are shown in the list (kept across refreshes).
	private quotedOpen = false;

	// `downloads`: which kinds of media the settings download (others get no toggle).
	constructor(app: App, private readonly notes: T[], private readonly downloads: UpdateMedia, private readonly resolve: (choice: UpdateChoice<T> | null) => void) {
		super(app);
		this.setTitle("Update saved posts");
		this.modalEl.classList.add("x-clipper-update", "x-clipper-sections");

		const caution = this.section("Caution", false, "x-clipper-update-caution");
		caution.note.setText("Slow, many requests");
		caution.body.createEl("p", { cls: "setting-item-description", text: "Each chosen post is fetched again and its note rewritten with the current template and settings: text, properties, media and file name." });
		caution.body.createEl("p", { cls: "setting-item-description", text: "Kept: the note's tags and the links to it. Lost: your own edits to the note. A post that cannot be fetched leaves its note unchanged, but for its errors property; a post gone from X (deleted, private) is marked post_unavailable and left out of the next updates." });
		caution.body.createEl("p", { cls: "setting-item-description", text: "Many notes take a long time and many requests, which can get limited: filter to the posts you need. You can stop at any time." });

		// "Add a filter" sits in the header (shown while the section is open); a
		// click on it does not fold the section.
		const filters = this.section("Filters", true);
		const lines = filters.body.createDiv({ cls: "x-clipper-filters" });
		const add = filters.control.createEl("button", { cls: "x-clipper-filter-add", attr: { type: "button" } });
		setIcon(add.createSpan({ cls: "x-clipper-filter-add-icon" }), "plus");
		add.createSpan({ text: "Add a filter" });
		add.addEventListener("click", (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			this.filterMenu(lines).showAtMouseEvent(event);
		});

		const kinds = (["images", "videos", "covers"] as const).filter((kind) => downloads[kind]);
		const media = kinds.length ? this.section("Media", false) : undefined;
		for (const kind of kinds) {
			new Setting(media!.body).setName(`Download ${kind} again`).addToggle((toggle) => toggle.setValue(this.media[kind]).onChange((value) => { this.media[kind] = value; this.refresh(); }));
		}

		const matching = this.section("Matching notes", true);
		const list = matching.body.createDiv({ cls: "x-clipper-update-list" });

		// The buttons, side by side at the end, like the clip dialog's.
		let submit!: ButtonComponent;
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((button) => (submit = button).setCta().onClick(() => {
				const chosen = this.matching();
				if (!chosen.length) return;
				this.chosen = { notes: chosen, media: { ...this.media } };
				this.close();
			}));

		this.refresh = () => {
			const kept = kinds.filter((kind) => !this.media[kind]);
			media?.note.setText(kept.length ? `Keeps the existing ${kept.join(", ")}` : `Downloads ${kinds.join(", ")} again`);
			const matched = this.matching();
			matching.note.setText(`${plural(matched.length, "note")} / ${notes.length}`);
			this.renderList(list, matched);
			submit.setButtonText(matched.length ? `Update ${plural(matched.length, "note")}` : "No notes match");
			submit.setDisabled(!matched.length);
		};
		this.refresh();
		// Posts gone from X cannot be updated: left out unless that filter is changed or removed.
		if (notes.some((note) => isUnavailable(note.facts))) this.addFilter(lines, { kind: "unavailable", only: false }, UNAVAILABLE_TITLE);
	}

	private matching(): T[] { return this.notes.filter((note) => matchesAll(note.facts, this.conditions)); }

	private section(title: string, open: boolean, cls = ""): { body: HTMLElement; note: HTMLElement; control: HTMLElement } {
		return collapsibleSection(this.contentEl, title, open, cls);
	}

	// "Add a filter": every filter, but one quoted posts' filter at most, and only
	// when there are quoted posts' notes; "Pending posts" and "Posts with errors"
	// when some notes have that property and its filter is not there yet.
	private filterMenu(lines: HTMLElement): Menu {
		const menu = new Menu();
		const quoted = this.notes.some((note) => note.facts.quoted) && !this.conditions.some((condition) => condition.kind === "quoted");
		const unavailable = this.notes.some((note) => isUnavailable(note.facts)) && !this.conditions.some((condition) => condition.kind === "unavailable");
		const offered = (property: string): boolean => this.notes.some((note) => hasProperty(note.facts, property))
			&& !this.conditions.some((condition) => condition.kind === "property" && condition.name.trim().toLowerCase() === property);
		for (const filter of FILTERS) {
			if (filter.kind === "quoted" && !quoted) continue;
			if (filter.kind === "unavailable" && !unavailable) continue;
			if (filter.shortcut && !offered(filter.shortcut)) continue;
			menu.addItem((item) => item.setTitle(filter.title).setIcon(filter.icon).onClick(() => this.addFilter(lines, filter.make(), filter.title)));
		}
		return menu;
	}

	// One filter line: its name, its fields and a remove button.
	addFilter(lines: HTMLElement, condition: Condition, title: string): void {
		this.conditions.push(condition);
		const line = lines.createDiv({ cls: "x-clipper-filter" });
		const head = line.createDiv({ cls: "x-clipper-filter-head" });
		head.createSpan({ cls: "setting-item-name x-clipper-filter-name", text: title });
		const remove = head.createEl("button", { cls: "clickable-icon x-clipper-filter-remove", attr: { type: "button", "aria-label": "Remove filter" } });
		setIcon(remove, "x");
		remove.addEventListener("click", () => {
			this.conditions.splice(this.conditions.indexOf(condition), 1);
			line.remove();
			this.refresh();
		});
		const fields = line.createDiv({ cls: "x-clipper-filter-fields" });
		// Password managers are asked to ignore the fields.
		// Typed as is: no automatic capitals, corrections or spell check.
		const input = (placeholder: string): HTMLInputElement => fields.createEl("input", { attr: {
			type: "text", placeholder, autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", "data-1p-ignore": "true", "data-lpignore": "true",
		} });
		const words = (value: string): string[] => value.split(/[\s,]+/).filter(Boolean);
		switch (condition.kind) {
			case "date":
				for (const bound of ["from", "until"] as const) {
					const field = fields.createEl("label", { cls: "setting-item-description x-clipper-filter-bound" });
					field.createSpan({ text: bound === "from" ? "From" : "Until" });
					const el = field.createEl("input", { attr: { type: "datetime-local" } });
					el.addEventListener("input", () => {
						const time = el.value ? new Date(el.value).getTime() : NaN;
						condition[bound] = Number.isNaN(time) ? undefined : time;
						this.refresh();
					});
				}
				break;
			case "tags": {
				const el = input("#tag #other");
				const set = (value: string): void => { condition.tags = words(value); this.refresh(); };
				el.addEventListener("input", () => set(el.value));
				new TagSuggest(this.app, el, set);
				break;
			}
			case "author": {
				const el = input("@username");
				const set = (value: string): void => { condition.authors = words(value); this.refresh(); };
				el.addEventListener("input", () => set(el.value));
				new WordSuggest(this.app, el, () => savedAuthors(this.notes), "@", /^[@＠]/, set);
				break;
			}
			case "property": {
				const name = input("Name, e.g. author_handle");
				const value = input("Contains (optional)");
				name.value = condition.name;
				value.value = condition.value;
				value.toggle(Boolean(condition.name.trim()));
				const setName = (text: string): void => { condition.name = text; value.toggle(Boolean(text.trim())); this.refresh(); };
				const setValue = (text: string): void => { condition.value = text; this.refresh(); };
				name.addEventListener("input", () => setName(name.value));
				value.addEventListener("input", () => setValue(value.value));
				const facts = this.notes.map((note) => note.facts);
				new ValueSuggest(this.app, name, () => propertyNames(facts), setName);
				new ValueSuggest(this.app, value, () => propertyValues(facts, condition.name), setValue);
				break;
			}
			case "quoted":
			case "unavailable": {
				const select = fields.createEl("select", { cls: "dropdown" });
				select.createEl("option", { text: "Left out", attr: { value: "out" } });
				select.createEl("option", { text: "Only these", attr: { value: "only" } });
				select.value = condition.only ? "only" : "out";
				select.addEventListener("change", () => { condition.only = select.value === "only"; this.refresh(); });
				break;
			}
		}
		this.refresh();
	}

	// The matching notes, each with its author and saved date: the clipped ones,
	// then the quoted posts' notes in a collapsible group; the first 100 of each.
	private renderList(list: HTMLElement, matched: T[]): void {
		list.empty();
		if (!matched.length) { list.createDiv({ cls: "x-clipper-update-empty", text: "No saved post matches these filters." }); return; }
		const own = matched.filter((note) => !note.facts.quoted);
		const quoted = matched.filter((note) => note.facts.quoted);
		if (own.length) this.renderNotes(list.createEl("ul"), own);
		if (!quoted.length) return;
		const group = list.createEl("details", { cls: "x-clipper-update-quoted" });
		group.open = this.quotedOpen;
		group.addEventListener("toggle", () => { this.quotedOpen = group.open; });
		const summary = group.createEl("summary");
		setIcon(summary.createSpan({ cls: "x-clipper-section-chevron" }), "chevron-right");
		summary.createSpan({ cls: "x-clipper-section-title", text: "Quoted posts' notes" });
		summary.createSpan({ cls: "x-clipper-section-summary", text: plural(quoted.length, "note") });
		this.renderNotes(group.createEl("ul"), quoted);
	}

	private renderNotes(list: HTMLElement, notes: T[]): void {
		const LIMIT = 100;
		const date = (time: number): string => new Date(time).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
		for (const note of notes.slice(0, LIMIT)) {
			const item = list.createEl("li");
			item.createSpan({ cls: "x-clipper-update-name", text: note.label });
			const details = [note.facts.author ? `@${note.facts.author.replace(/^[@＠]/, "")}` : "", note.facts.saved !== undefined ? `saved ${date(note.facts.saved)}` : ""].filter(Boolean);
			if (details.length) item.createSpan({ cls: "x-clipper-update-details", text: details.join(" · ") });
		}
		if (notes.length > LIMIT) list.createEl("li", { cls: "x-clipper-update-empty", text: `and ${notes.length - LIMIT} more` });
	}

	onClose(): void { this.resolve(this.chosen); }
}
