import type { ClipProgress } from "./modal";

interface ProgressView { title: HTMLElement; bar: HTMLProgressElement; status: HTMLElement; cancel: HTMLButtonElement; }

// Progress of a whole clip, from the click to the end: fetching counts for a fifth
// of the bar, saving (with its downloads) for the rest. It can be shown in several
// places at once (the clip dialog, then the background notice when it is closed).
export class ClipProgressPanel {
	private static readonly FETCH_SHARE = 0.2;
	private title = "Starting...";
	private status = "";
	private done = 0;
	private saving = { current: 0, total: 0 };
	private cancelDownload?: () => void;
	private canceling = false;
	private readonly views = new Set<ProgressView>();

	// Builds the panel in `container`; `buttons` adds buttons next to Cancel download.
	attach(container: HTMLElement, buttons?: (row: HTMLElement) => void): ProgressView {
		const box = container.createDiv({ cls: "x-clipper-download" });
		const title = box.createDiv();
		const bar = box.createEl("progress");
		bar.max = 1;
		const status = box.createDiv({ cls: "x-clipper-download-status" });
		const row = box.createDiv({ cls: "x-clipper-download-buttons" });
		const cancel = row.createEl("button", { text: "Cancel download", attr: { type: "button" } });
		cancel.addEventListener("click", () => {
			if (!this.cancelDownload || this.canceling) return;
			this.canceling = true;
			this.cancelDownload();
			this.render();
		});
		buttons?.(row);
		const view = { title, bar, status, cancel };
		this.views.add(view);
		this.render();
		return view;
	}
	detach(view: ProgressView): void { this.views.delete(view); }

	readonly update: ClipProgress = (step, current, total, download) => {
		const share = ClipProgressPanel.FETCH_SHARE;
		if (step === "Fetching") {
			this.title = total > 1 ? `Fetching post ${current} of ${total}...` : "Fetching post...";
			this.advance(share * (current - 1) / Math.max(total, 1));
		} else if (step === "Saving") {
			this.saving = { current, total };
			this.title = total > 1 ? `Saving post ${current} of ${total}...` : "Saving post...";
			this.status = "";
			this.advance(share + (1 - share) * (current - 1) / Math.max(total, 1));
		} else if (step === "Downloading" && download) {
			if (this.cancelDownload !== download.cancel) { this.cancelDownload = download.cancel; this.canceling = false; }
			const what = `${download.title.charAt(0).toLowerCase()}${download.title.slice(1)}`;
			this.title = this.saving.total > 1 ? `Saving post ${this.saving.current} of ${this.saving.total}: ${what}...` : `${download.title}...`;
			this.status = download.status;
			const part = total ? current / total : 0;
			this.advance(share + (1 - share) * (Math.max(this.saving.current, 1) - 1 + part) / Math.max(this.saving.total, 1));
		} else if (step === "Downloaded") {
			this.cancelDownload = undefined;
			this.canceling = false;
			this.status = "";
		}
		this.render();
	};

	finish(): void {
		this.advance(1);
		this.title = "Done";
		this.status = "";
		this.cancelDownload = undefined;
		this.render();
	}

	// The bar never moves back (a post's second video starts again from 0 bytes).
	private advance(value: number): void { this.done = Math.max(this.done, Math.min(value, 1)); }

	private render(): void {
		for (const view of this.views) {
			view.title.setText(this.title);
			view.bar.value = this.done;
			view.status.setText(this.canceling ? "Canceling..." : this.status);
			if (this.cancelDownload) view.cancel.show(); else view.cancel.hide();
			view.cancel.disabled = this.canceling;
		}
	}
}
