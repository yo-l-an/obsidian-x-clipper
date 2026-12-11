// Whether Obsidian is in the background, on mobile: switching to another app
// cuts its connections, so a download that fails then was interrupted, and is
// tried again once Obsidian is back. On desktop (not watched), a hidden window
// keeps its connections, and nothing here changes anything.
let hidden = false;
let hiddenAt = Number.NEGATIVE_INFINITY;
let waiting: Array<() => void> = [];

export const INTERRUPTED = "Interrupted while Obsidian was in the background";

// Called when Obsidian goes to the background (true) or comes back (false).
export function setInBackground(value: boolean, now = Date.now()): void {
	if (value && !hidden) hiddenAt = now;
	hidden = value;
	if (!value) { const resume = waiting; waiting = []; resume.forEach((wake) => wake()); }
}

// Whether Obsidian is in the background, or was at some point since `since`.
export function wentToBackground(since: number): boolean {
	return hidden || hiddenAt >= since;
}

// Resolves at once in the foreground, else when Obsidian comes back.
export function untilForeground(): Promise<void> {
	return hidden ? new Promise((resume) => waiting.push(resume)) : Promise.resolve();
}
