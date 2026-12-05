import { AbstractInputSuggest, TFolder, type App } from "obsidian";

// Suggests the vault's folders, subfolders included, while typing a folder
// path: folders that start with the typed text first, then ones containing it.
// Picking one fills the field.
export class FolderSuggest extends AbstractInputSuggest<string> {
	constructor(private readonly vaultApp: App, private readonly input: HTMLInputElement, private readonly onPick: (value: string) => void) {
		super(vaultApp, input);
		this.limit = 20;
	}
	protected getSuggestions(query: string): string[] {
		const typed = query.trim().toLowerCase();
		const folders = this.vaultApp.vault.getAllLoadedFiles()
			.filter((file): file is TFolder => file instanceof TFolder && file.path !== "/" && file.path !== "")
			.map((folder) => folder.path).sort((a, b) => a.localeCompare(b));
		return [
			...folders.filter((path) => path.toLowerCase().startsWith(typed)),
			...folders.filter((path) => !path.toLowerCase().startsWith(typed) && path.toLowerCase().includes(typed)),
		];
	}
	renderSuggestion(path: string, el: HTMLElement): void { el.setText(path); }
	selectSuggestion(path: string): void {
		this.input.value = path;
		this.onPick(path);
		this.close();
	}
}
