import type { Plugin } from "obsidian";

// A translated post's text is written as an x-clipper-tabs callout holding one
// x-clipper-tab callout per version (see withTranslation). Here, in reading view
// and live preview, its tab titles become a row of tabs and only the chosen
// version shows. Without the plugin, both versions show one after the other.
const TABS = '.callout[data-callout="x-clipper-tabs"]';
const TAB = '.callout[data-callout="x-clipper-tab"]';

export function renderTabs(root: HTMLElement): void {
	const boxes = [...(root.matches?.(TABS) ? [root] : []), ...Array.from(root.querySelectorAll<HTMLElement>(TABS))];
	for (const box of boxes) {
		if (box.classList.contains("x-clipper-tabs-ready")) continue;
		const content = Array.from(box.children).find((child) => child.classList.contains("callout-content"));
		const panes = content ? Array.from(content.children).filter((child): child is HTMLElement => child.matches(TAB)) : [];
		if (panes.length < 2) continue;
		const doc = box.ownerDocument;
		const bar = doc.createElement("div");
		bar.className = "x-clipper-tab-bar";
		bar.setAttribute("role", "tablist");
		const buttons = panes.map((pane, index) => {
			const button = doc.createElement("button");
			button.className = "x-clipper-tab";
			button.type = "button";
			button.setAttribute("role", "tab");
			button.textContent = pane.querySelector(".callout-title-inner")?.textContent?.trim() || `Version ${index + 1}`;
			// In live preview, a click in a callout would open its source for editing.
			button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
			button.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); select(index); });
			bar.appendChild(button);
			return button;
		});
		const select = (chosen: number): void => {
			panes.forEach((pane, index) => pane.classList.toggle("is-active", index === chosen));
			buttons.forEach((button, index) => {
				button.classList.toggle("is-active", index === chosen);
				button.setAttribute("aria-selected", String(index === chosen));
			});
		};
		box.insertBefore(bar, content ?? null);
		box.classList.add("x-clipper-tabs-ready");
		select(0);
	}
}

export function registerTabs(plugin: Plugin): void {
	plugin.registerMarkdownPostProcessor((element) => renderTabs(element));
}
