import { editorInfoField, editorLivePreviewField, type MarkdownPostProcessorContext, type Plugin } from "obsidian";
import { RangeSetBuilder, StateField, type EditorState, type Transaction } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

// A translated post's text is plain note text: each language after a paragraph
// holding its title, then an end marker (see withTranslation). The note starts
// with an x-clipper-translation callout listing the languages' titles. Here that
// list becomes the note's one tab menu, and only the chosen language of every
// post shows: in reading view, the other language's sections and the markers are
// hidden; in live preview, their lines are. In source mode, and without the
// plugin, both languages show one after the other.
const MENU = '.callout[data-callout="x-clipper-translation"]';
const SOURCE = "data-x-clipper-source";
const PART = "data-x-clipper-language";
const TITLE_LINE = /^<span class="x-clipper-language">.*<\/span>\s*$/;
const END_LINE = /^<!-- x-clipper-languages-end -->\s*$/;

// Line numbers (from 0) of a post's languages: the first title to the end
// marker, and each language's text without the blank lines around it.
export interface LanguageGroup { start: number; end: number; languages: Array<{ from: number; to: number }> }

export function languageGroups(lines: readonly string[]): LanguageGroup[] {
	const groups: LanguageGroup[] = [];
	let titles: number[] = [];
	lines.forEach((line, number) => {
		if (TITLE_LINE.test(line)) titles.push(number);
		else if (END_LINE.test(line) && titles.length) {
			const languages = titles.map((title, index) => {
				let from = title + 1, to = (titles[index + 1] ?? number) - 1;
				while (from <= to && !lines[from].trim()) from++;
				while (to >= from && !lines[to].trim()) to--;
				return { from, to };
			});
			if (languages.length > 1) groups.push({ start: titles[0], end: number, languages });
			titles = [];
		}
	});
	return groups;
}

// The line ranges to hide so that only language `index` of each post shows.
export function hiddenLines(groups: readonly LanguageGroup[], index: number): Array<[number, number]> {
	return groups.flatMap((group): Array<[number, number]> => {
		const shown = group.languages[Math.min(index, group.languages.length - 1)];
		if (shown.from > shown.to) return [[group.start, group.end]];
		const ranges: Array<[number, number]> = [[group.start, shown.from - 1], [shown.to + 1, group.end]];
		return ranges.filter(([from, to]) => from <= to);
	});
}

// The language shown in each note (by path); the first by default.
const chosen = new Map<string, number>();
let refreshEditors = (): void => undefined;

function within(root: HTMLElement, selector: string): HTMLElement[] {
	return [...(root.matches?.(selector) ? [root] : []), ...Array.from(root.querySelectorAll<HTMLElement>(selector))];
}

function contentOf(callout: HTMLElement): HTMLElement | undefined {
	return Array.from(callout.children).find((child): child is HTMLElement => child.classList.contains("callout-content"));
}

function showButtons(bar: HTMLElement, index: number): void {
	Array.from(bar.children).forEach((button, position) => {
		button.classList.toggle("is-active", position === index);
		button.setAttribute("aria-selected", String(position === index));
	});
}

// A reading view section of a language: hidden unless it is the language shown.
function showPart(section: HTMLElement, index: number): void {
	const [language, count] = (section.getAttribute(PART) ?? "").split("/").map(Number);
	section.classList.toggle("x-clipper-language-hidden", language !== Math.min(index, count - 1));
}

// Shows language `index` everywhere the note `source` is rendered.
function choose(doc: Document, source: string, index: number): void {
	chosen.set(source, index);
	for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE}]`))) {
		if (element.getAttribute(SOURCE) !== source) continue;
		if (element.classList.contains("x-clipper-tab-bar")) showButtons(element, index);
		else if (element.hasAttribute(PART)) showPart(element, index);
	}
	refreshEditors();
}

// Turns the note's language list into its tab menu.
export function renderTabs(root: HTMLElement, source: string): void {
	const index = chosen.get(source) ?? 0;
	for (const menu of within(root, MENU)) {
		if (menu.classList.contains("x-clipper-tabs-ready")) continue;
		const titles = Array.from(contentOf(menu)?.querySelectorAll("li") ?? []).map((item) => item.textContent?.trim() ?? "").filter(Boolean);
		if (titles.length < 2) continue;
		const doc = menu.ownerDocument;
		const bar = doc.createElement("div");
		bar.className = "x-clipper-tab-bar";
		bar.setAttribute("role", "tablist");
		bar.setAttribute(SOURCE, source);
		titles.forEach((title, position) => {
			const button = doc.createElement("button");
			button.className = "x-clipper-tab";
			button.type = "button";
			button.setAttribute("role", "tab");
			button.textContent = title;
			// In live preview, a click in a callout would open its source for editing.
			button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
			button.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); choose(doc, source, position); });
			bar.appendChild(button);
		});
		menu.insertBefore(bar, menu.firstChild);
		menu.classList.add("x-clipper-tabs-ready");
		showButtons(bar, index);
	}
}

// The last note text parsed, as the reading view asks once per section.
let parsed: { text: string; groups: LanguageGroup[] } | undefined;

// Reading view: marks a section that belongs to a post's languages, and hides it
// unless it is the text of the language shown.
export function markSection(section: HTMLElement, source: string, info: { text: string; lineStart: number; lineEnd: number } | null): void {
	if (!info || !info.text.includes("x-clipper-languages-end")) return;
	if (parsed?.text !== info.text) parsed = { text: info.text, groups: languageGroups(info.text.split("\n")) };
	const group = parsed.groups.find((candidate) => candidate.start <= info.lineStart && info.lineEnd <= candidate.end);
	if (!group) return;
	const language = group.languages.findIndex((part) => part.from <= info.lineStart && info.lineEnd <= part.to);
	section.setAttribute(SOURCE, source);
	if (language < 0) {
		section.classList.add("x-clipper-language-marker");
		return;
	}
	section.setAttribute(PART, `${language}/${group.languages.length}`);
	showPart(section, chosen.get(source) ?? 0);
}

// Live preview: hides the lines of the other languages and the markers.
function hiddenDecorations(state: EditorState): DecorationSet {
	if (!state.field(editorLivePreviewField, false)) return Decoration.none;
	const text = state.doc.toString();
	if (!text.includes("x-clipper-languages-end")) return Decoration.none;
	const index = chosen.get(state.field(editorInfoField, false)?.file?.path ?? "") ?? 0;
	const builder = new RangeSetBuilder<Decoration>();
	for (const [from, to] of hiddenLines(languageGroups(text.split("\n")), index)) {
		builder.add(state.doc.line(from + 1).from, state.doc.line(to + 1).to, Decoration.replace({ block: true }));
	}
	return builder.finish();
}

function changesView(transaction: Transaction): boolean {
	return transaction.docChanged || transaction.reconfigured
		|| transaction.startState.field(editorLivePreviewField, false) !== transaction.state.field(editorLivePreviewField, false);
}

const hiddenLanguages = StateField.define<DecorationSet>({
	create: hiddenDecorations,
	update: (value, transaction) => changesView(transaction) ? hiddenDecorations(transaction.state) : value,
	provide: (field) => [EditorView.decorations.from(field), EditorView.atomicRanges.of((view) => view.state.field(field))],
});

export function registerTabs(plugin: Plugin): void {
	plugin.registerMarkdownPostProcessor((element, context: MarkdownPostProcessorContext) => {
		renderTabs(element, context.sourcePath);
		markSection(element, context.sourcePath, context.getSectionInfo(element));
	});
	plugin.registerEditorExtension(hiddenLanguages);
	// Rebuilds the editors' extensions, which recomputes the hidden lines.
	refreshEditors = () => plugin.app.workspace.updateOptions();
}
