import { AbstractInputSuggest, TFolder, type App } from "obsidian";

// Suggests values for a whole field while typing: the ones that start with the
// typed text first, then ones containing it. Picking one fills the field.
export class ValueSuggest extends AbstractInputSuggest<string> {
	// `list` gives the values, read each time the suggestions show.
	constructor(app: App, private readonly input: HTMLInputElement, private readonly list: () => string[], private readonly onPick: (value: string) => void) {
		super(app, input);
		this.limit = 20;
	}
	protected getSuggestions(query: string): string[] {
		const typed = query.trim().toLowerCase();
		const values = this.list().filter((value) => value.toLowerCase() !== typed);
		return [
			...values.filter((value) => value.toLowerCase().startsWith(typed)),
			...values.filter((value) => !value.toLowerCase().startsWith(typed) && value.toLowerCase().includes(typed)),
		];
	}
	renderSuggestion(value: string, el: HTMLElement): void { el.setText(value); }
	selectSuggestion(value: string): void {
		this.input.value = value;
		this.onPick(value);
		this.close();
	}
}

// The vault's folders, subfolders included (not the root).
function vaultFolders(app: App): string[] {
	return app.vault.getAllLoadedFiles()
		.filter((file): file is TFolder => file instanceof TFolder && file.path !== "/" && file.path !== "")
		.map((folder) => folder.path).sort((a, b) => a.localeCompare(b));
}

export class FolderSuggest extends ValueSuggest {
	constructor(app: App, input: HTMLInputElement, onPick: (value: string) => void) {
		super(app, input, () => vaultFolders(app), onPick);
	}
}
