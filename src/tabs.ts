import { editorInfoField, editorLivePreviewField, type MarkdownPostProcessorContext, type Plugin } from "obsidian";
import { RangeSetBuilder, StateField, type EditorState, type Transaction } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

// A translated post's text is plain note text: each version after a paragraph
// holding its title, then an end marker (see withTranslation). The note starts
// with an x-clipper-translation callout listing the versions' titles. Here that
// list becomes the note's one tab menu, and only the chosen version of every
// post shows: in reading view, the other version's sections and the markers are
// hidden; in live preview, their lines are. In source mode, and without the
// plugin, both versions show one after the other.
const MENU = '.callout[data-callout="x-clipper-translation"]';
const SOURCE = "data-x-clipper-source";
const PART = "data-x-clipper-version";
const TITLE_LINE = /^<span class="x-clipper-version-title">.*<\/span>\s*$/;
const END_LINE = /^<!-- x-clipper-version-end -->\s*$/;

// Line numbers (from 0) of a post's versions: the first title to the end
// marker, and each version's text without the blank lines around it.
export interface VersionGroup { start: number; end: number; versions: Array<{ from: number; to: number }> }

export function versionGroups(lines: readonly string[]): VersionGroup[] {
	const groups: VersionGroup[] = [];
	let titles: number[] = [];
	lines.forEach((line, number) => {
		if (TITLE_LINE.test(line)) titles.push(number);
		else if (END_LINE.test(line) && titles.length) {
			const versions = titles.map((title, index) => {
				let from = title + 1, to = (titles[index + 1] ?? number) - 1;
				while (from <= to && !lines[from].trim()) from++;
				while (to >= from && !lines[to].trim()) to--;
				return { from, to };
			});
			if (versions.length > 1) groups.push({ start: titles[0], end: number, versions });
			titles = [];
		}
	});
	return groups;
}

// The line ranges to hide so that only version `index` of each post shows.
export function hiddenLines(groups: readonly VersionGroup[], index: number): Array<[number, number]> {
	return groups.flatMap((group): Array<[number, number]> => {
		const shown = group.versions[Math.min(index, group.versions.length - 1)];
		if (shown.from > shown.to) return [[group.start, group.end]];
		const ranges: Array<[number, number]> = [[group.start, shown.from - 1], [shown.to + 1, group.end]];
		return ranges.filter(([from, to]) => from <= to);
	});
}

// The version shown in each note (by path); the first by default.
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

// A reading view section of a version: hidden unless it is the version shown.
function showPart(section: HTMLElement, index: number): void {
	const [version, count] = (section.getAttribute(PART) ?? "").split("/").map(Number);
	section.classList.toggle("x-clipper-version-hidden", version !== Math.min(index, count - 1));
}

// Shows version `index` everywhere the note `source` is rendered.
function choose(doc: Document, source: string, index: number): void {
	chosen.set(source, index);
	for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE}]`))) {
		if (element.getAttribute(SOURCE) !== source) continue;
		if (element.classList.contains("x-clipper-tab-bar")) showButtons(element, index);
		else if (element.hasAttribute(PART)) showPart(element, index);
	}
	refreshEditors();
}

// Turns the note's version list into its tab menu.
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
let parsed: { text: string; groups: VersionGroup[] } | undefined;

// Reading view: marks a section that belongs to a post's versions, and hides it
// unless it is the text of the version shown.
export function markSection(section: HTMLElement, source: string, info: { text: string; lineStart: number; lineEnd: number } | null): void {
	if (!info || !info.text.includes("x-clipper-version-end")) return;
	if (parsed?.text !== info.text) parsed = { text: info.text, groups: versionGroups(info.text.split("\n")) };
	const group = parsed.groups.find((candidate) => candidate.start <= info.lineStart && info.lineEnd <= candidate.end);
	if (!group) return;
	const version = group.versions.findIndex((part) => part.from <= info.lineStart && info.lineEnd <= part.to);
	section.setAttribute(SOURCE, source);
	if (version < 0) {
		section.classList.add("x-clipper-version-marker");
		return;
	}
	section.setAttribute(PART, `${version}/${group.versions.length}`);
	showPart(section, chosen.get(source) ?? 0);
}

// Live preview: hides the lines of the other versions and the markers.
function hiddenDecorations(state: EditorState): DecorationSet {
	if (!state.field(editorLivePreviewField, false)) return Decoration.none;
	const text = state.doc.toString();
	if (!text.includes("x-clipper-version-end")) return Decoration.none;
	const index = chosen.get(state.field(editorInfoField, false)?.file?.path ?? "") ?? 0;
	const builder = new RangeSetBuilder<Decoration>();
	for (const [from, to] of hiddenLines(versionGroups(text.split("\n")), index)) {
		builder.add(state.doc.line(from + 1).from, state.doc.line(to + 1).to, Decoration.replace({ block: true }));
	}
	return builder.finish();
}

function changesView(transaction: Transaction): boolean {
	return transaction.docChanged || transaction.reconfigured
		|| transaction.startState.field(editorLivePreviewField, false) !== transaction.state.field(editorLivePreviewField, false);
}

const hiddenVersions = StateField.define<DecorationSet>({
	create: hiddenDecorations,
	update: (value, transaction) => changesView(transaction) ? hiddenDecorations(transaction.state) : value,
	provide: (field) => [EditorView.decorations.from(field), EditorView.atomicRanges.of((view) => view.state.field(field))],
});

export function registerTabs(plugin: Plugin): void {
	plugin.registerMarkdownPostProcessor((element, context: MarkdownPostProcessorContext) => {
		renderTabs(element, context.sourcePath);
		markSection(element, context.sourcePath, context.getSectionInfo(element));
	});
	plugin.registerEditorExtension(hiddenVersions);
	// Rebuilds the editors' extensions, which recomputes the hidden lines.
	refreshEditors = () => plugin.app.workspace.updateOptions();
}
