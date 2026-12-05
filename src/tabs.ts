import type { Plugin } from "obsidian";

// A translated post's text is one flat x-clipper-tabs callout holding both
// versions, each after a paragraph with its title (see withTranslation), and the
// note starts with an x-clipper-translation callout listing the versions'
// titles. Here, in reading view and live preview, each version is wrapped in an
// x-clipper-version element and that list becomes the note's one tab menu: it
// shows the same version of every post of the note. Without the plugin, both
// versions show one after the other.
const MENU = '.callout[data-callout="x-clipper-translation"]';
const VERSIONS = '.callout[data-callout="x-clipper-tabs"]';
const TITLE = "x-clipper-version-title";
const VERSION = "x-clipper-version";
const SOURCE = "data-x-clipper-source";

// The version shown in each note (by path); the first by default.
const chosen = new Map<string, number>();

function within(root: HTMLElement, selector: string): HTMLElement[] {
	return [...(root.matches?.(selector) ? [root] : []), ...Array.from(root.querySelectorAll<HTMLElement>(selector))];
}

function contentOf(callout: HTMLElement): HTMLElement | undefined {
	return Array.from(callout.children).find((child): child is HTMLElement => child.classList.contains("callout-content"));
}

// Wraps each title paragraph and what follows it, up to the next title, in a
// version element.
function wrapVersions(content: HTMLElement): void {
	let version: HTMLElement | undefined;
	for (const child of Array.from(content.children)) {
		if (child.tagName === "P" && child.querySelector(`:scope > .${TITLE}`)) {
			version = content.ownerDocument.createElement("div");
			version.className = VERSION;
			content.insertBefore(version, child);
			child.classList.add(TITLE);
		}
		version?.appendChild(child);
	}
}

function showVersion(box: HTMLElement, index: number): void {
	const versions = Array.from(contentOf(box)?.children ?? []).filter((child) => child.classList.contains(VERSION));
	const shown = Math.min(index, versions.length - 1);
	versions.forEach((version, position) => version.classList.toggle("is-active", position === shown));
}

function showButtons(bar: HTMLElement, index: number): void {
	Array.from(bar.children).forEach((button, position) => {
		button.classList.toggle("is-active", position === index);
		button.setAttribute("aria-selected", String(position === index));
	});
}

// Shows version `index` everywhere the note `source` is rendered in this window.
function choose(doc: Document, source: string, index: number): void {
	chosen.set(source, index);
	for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE}]`))) {
		if (element.getAttribute(SOURCE) !== source) continue;
		if (element.classList.contains("x-clipper-tab-bar")) showButtons(element, index);
		else showVersion(element, index);
	}
}

export function renderTabs(root: HTMLElement, source: string): void {
	const index = chosen.get(source) ?? 0;
	for (const box of within(root, VERSIONS)) {
		if (box.classList.contains("x-clipper-tabs-ready")) continue;
		const content = contentOf(box);
		if (content) wrapVersions(content);
		box.classList.add("x-clipper-tabs-ready");
		box.setAttribute(SOURCE, source);
		showVersion(box, index);
	}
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

export function registerTabs(plugin: Plugin): void {
	plugin.registerMarkdownPostProcessor((element, context) => renderTabs(element, context.sourcePath));
}
