import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";

// What a clip reports while it runs, in order: each post is fetched, then saved.
// Updating saved posts reports each note instead, fetched and saved in one step.
// Saving a post may download long videos (several parts; see media.ts), each
// reported from its start to its end.
export type ClipEvent =
	| { type: "fetch"; index: number; count: number }
	| { type: "save"; index: number; count: number }
	| { type: "update"; index: number; count: number }
	| { type: "download-start"; video: number; author: string; total?: number; cancel: () => void }
	| { type: "download-progress"; received: number }
	| { type: "download-end" };
export type ClipProgress = (event: ClipEvent) => void;

interface Download { video: number; author: string; total?: number; received: number; cancel: () => void; canceling: boolean }
// `row` holds Cancel download, Stop and the host's own buttons; without any, it is hidden.
interface ProgressView { title: HTMLElement; bar: HTMLProgressElement; status: HTMLElement; row: HTMLElement; cancel: HTMLButtonElement; stop?: HTMLButtonElement; ownButtons: boolean }

// Fetching fills the first fifth of the bar, saving (with its downloads) the rest.
const FETCH_SHARE = 0.2;
const megabytes = (bytes: number): string => (bytes / 1024 / 1024).toFixed(bytes < 100 * 1024 * 1024 ? 1 : 0);

// Progress of one clip, from the click to the end. It renders into any number of
// places at once (attach), though a clip shows it in one place at a time.
export class ClipProgressPanel {
	private step: Extract<ClipEvent, { type: "fetch" | "save" | "update" }> | undefined;
	private download: Download | undefined;
	private filled = 0;
	private stopping = false;
	private readonly views = new Set<ProgressView>();
	// `stop`, for a long run, adds a Stop button: the run ends after the current note.
	constructor(private readonly stop?: () => void) {}

	readonly report: ClipProgress = (event) => {
		switch (event.type) {
			case "fetch": case "save": case "update": this.step = event; break;
			case "download-start": this.download = { ...event, received: 0, canceling: false }; break;
			case "download-progress": if (this.download) this.download.received = event.received; break;
			case "download-end": this.download = undefined; break;
		}
		// The bar never moves back: a post's second video starts again from 0 bytes.
		this.filled = Math.max(this.filled, this.fraction());
		this.render();
	};

	// Builds the panel in `container`; `buttons` adds buttons after Cancel download.
	// Returns a function that removes it.
	attach(container: HTMLElement, buttons?: (row: HTMLElement) => void): () => void {
		const box = container.createDiv({ cls: "x-clipper-progress" });
		const title = box.createDiv();
		const bar = box.createEl("progress");
		bar.max = 1;
		const status = box.createDiv({ cls: "x-clipper-progress-status" });
		const row = box.createDiv({ cls: "x-clipper-progress-buttons" });
		const cancel = row.createEl("button", { text: "Cancel download", attr: { type: "button" } });
		cancel.addEventListener("click", () => this.cancelDownload());
		const stop = this.stop ? row.createEl("button", { text: "Stop", attr: { type: "button" } }) : undefined;
		stop?.addEventListener("click", () => this.stopRun());
		buttons?.(row);
		const view = { title, bar, status, row, cancel, stop, ownButtons: row.childElementCount > 1 };
		this.views.add(view);
		this.render();
		return () => { this.views.delete(view); box.remove(); };
	}

	private cancelDownload(): void {
		if (!this.download || this.download.canceling) return;
		this.download.canceling = true;
		this.download.cancel();
		this.render();
	}

	private stopRun(): void {
		if (this.stopping || !this.stop) return;
		this.stopping = true;
		this.stop();
		this.render();
	}

	private fraction(): number {
		if (!this.step) return 0;
		const { index, count } = this.step;
		if (this.step.type === "fetch") return FETCH_SHARE * (index - 1) / count;
		const part = this.download?.total ? this.download.received / this.download.total : 0;
		if (this.step.type === "update") return (index - 1 + part) / count;
		return FETCH_SHARE + (1 - FETCH_SHARE) * (index - 1 + part) / count;
	}

	private title(): string {
		const step = this.step;
		const of = step && step.count > 1 ? ` ${step.index} of ${step.count}` : "";
		const posts = step?.type === "fetch" ? `Fetching post${of}` : step?.type === "update" ? `Updating note${of}` : `Saving post${of}`;
		if (!this.download) return step ? `${posts}...` : "Starting...";
		const video = `video ${this.download.video} of @${this.download.author}...`;
		return of ? `${posts}: downloading ${video}` : `Downloading ${video}`;
	}

	private status(): string {
		const download = this.download;
		if (!download) return "";
		if (download.canceling) return "Canceling...";
		const { received, total } = download;
		return total ? `${megabytes(received)} of ${megabytes(total)} MB · ${Math.floor(received / total * 100)}%` : `${megabytes(received)} MB`;
	}

	private render(): void {
		const title = this.title(), status = this.status();
		for (const view of this.views) {
			view.title.setText(title);
			view.bar.value = this.filled;
			view.status.setText(status);
			view.cancel.toggle(Boolean(this.download));
			view.row.toggle(Boolean(this.download) || view.ownButtons);
			view.cancel.disabled = Boolean(this.download?.canceling);
			if (view.stop) {
				view.stop.disabled = this.stopping;
				view.stop.setText(this.stopping ? "Stopping after this note..." : "Stop");
			}
		}
	}
}

// A notice that shows a progress panel until hidden. A click on it would dismiss
// it while the clip goes on, so clicks stay inside.
export class ProgressNotice {
	private readonly notice = new Notice("", 0);
	private readonly detach: () => void;
	constructor(panel: ClipProgressPanel) {
		const box = this.notice.messageEl.createDiv({ cls: "x-clipper-progress-notice" });
		box.addEventListener("click", (event) => event.stopPropagation());
		this.detach = panel.attach(box);
	}
	hide(): void { this.detach(); this.notice.hide(); }
}

// Progress for a clip without a dialog (from an obsidian:// link): a notice shows
// each long video download while it runs. Other steps are quick and not shown.
export function downloadNotices(): ClipProgress {
	const panel = new ClipProgressPanel();
	let notice: ProgressNotice | undefined;
	return (event) => {
		if (event.type === "download-start") notice ??= new ProgressNotice(panel);
		panel.report(event);
		if (event.type === "download-end") { notice?.hide(); notice = undefined; }
	};
}

// Where a clip's progress is shown: in its dialog until that is closed ("Continue
// in background", Escape...), then in a notice, until the clip ends.
type ProgressPlace = { in: "dialog"; detach: () => void } | { in: "notice"; notice: ProgressNotice } | { in: "nowhere" };

// The progress of a clip started from the clip dialog; `end` closes whichever is shown.
export class ClipProgressModal extends Modal {
	private place: ProgressPlace = { in: "nowhere" };
	private ended = false;
	constructor(app: App, private readonly panel: ClipProgressPanel, count: number, title = count > 1 ? `Clipping ${count} posts` : "Clipping post") {
		super(app);
		this.setTitle(title);
	}
	onOpen(): void {
		const detach = this.panel.attach(this.contentEl, (row) => {
			row.createEl("button", { text: "Continue in background", cls: "mod-cta", attr: { type: "button" } }).addEventListener("click", () => this.close());
		});
		this.place = { in: "dialog", detach };
	}
	onClose(): void {
		if (this.place.in !== "dialog") return;
		this.place.detach();
		this.place = this.ended ? { in: "nowhere" } : { in: "notice", notice: new ProgressNotice(this.panel) };
	}
	end(): void {
		this.ended = true;
		if (this.place.in === "dialog") this.close();
		else if (this.place.in === "notice") this.place.notice.hide();
		this.place = { in: "nowhere" };
	}
}
