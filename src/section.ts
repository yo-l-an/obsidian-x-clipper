import { setIcon } from "obsidian";

// A collapsible section whose header is a setting row, as in the clip and update
// dialogs: a chevron and its title, a one-line summary under it (`note`) and, on
// the right, its control (`control`). The dialog needs the "x-clipper-sections" class.
export function collapsibleSection(container: HTMLElement, title: string, open: boolean, cls = ""): { body: HTMLElement; note: HTMLElement; control: HTMLElement } {
	const details = container.createEl("details", { cls: `x-clipper-section ${cls}`.trim() });
	details.open = open;
	const summary = details.createEl("summary", { cls: "setting-item" });
	const info = summary.createDiv({ cls: "setting-item-info" });
	const name = info.createDiv({ cls: "setting-item-name" });
	setIcon(name.createSpan({ cls: "x-clipper-section-chevron" }), "chevron-right");
	name.createSpan({ cls: "x-clipper-section-title", text: title });
	const note = info.createDiv({ cls: "setting-item-description x-clipper-section-summary" });
	const control = summary.createDiv({ cls: "setting-item-control" });
	return { body: details.createDiv({ cls: "x-clipper-section-body" }), note, control };
}
