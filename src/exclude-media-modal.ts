import { Modal } from "obsidian";
import type { App } from "obsidian";

export interface NoteMedia { key: string; label: string; detail: string; remove: () => Promise<void>; }

// Lists the note's media (downloaded files and links), each with a button that
// removes it from the note and keeps it from being downloaded again.
export class ExcludeMediaModal extends Modal {
	constructor(app: App, private readonly media: NoteMedia[]) { super(app); }

	onOpen(): void {
		this.setTitle("Remove media from this post");
		const { contentEl } = this;
		this.modalEl.classList.add("x-clipper-exclude-media");
		contentEl.createEl("p", { text: "The media is removed from the note and never downloaded again for this post. To get it back, delete its line from the excluded_media property, then update the post.", cls: "setting-item-description" });
		const list = contentEl.createDiv({ cls: "x-clipper-exclude-list" });
		for (const item of this.media) {
			const row = list.createDiv({ cls: "x-clipper-exclude-row" });
			const text = row.createDiv({ cls: "x-clipper-exclude-text" });
			text.createDiv({ text: item.label });
			text.createDiv({ text: item.detail, cls: "setting-item-description" });
			const button = row.createEl("button", { text: "Remove", cls: "mod-warning" });
			button.addEventListener("click", () => {
				this.close();
				void item.remove();
			});
		}
	}

	onClose(): void { this.contentEl.empty(); }
}
