import type { DataAdapter } from "obsidian";
import { record } from "./constants";

// A clip that is not finished yet: written down when it starts, removed when it
// is done, so that a clip cut short (Obsidian closed by the phone, a crash, no
// connection) is picked up again the next time Obsidian starts or comes back.
// `note`: the note, once saved, when some of its media still has to be downloaded.
export type PendingClip = {
	id: string;
	url: string;
	tags: string;
	thread: boolean;
	translationFirst?: boolean;
	added: string;
	attempts: number;
	note?: string;
};

// A clip is tried again at most this many times, then dropped (its note's
// errors property and "Retry failed downloads" remain).
export const PENDING_ATTEMPTS = 3;

// The list, kept in a JSON file of the plugin's folder (not in the vault's
// notes). Writes go one after the other; the file is deleted once empty.
export class PendingClips {
	private entries: PendingClip[] = [];
	private writing: Promise<void> = Promise.resolve();

	constructor(private readonly adapter: DataAdapter, private readonly path: string) {}

	async load(): Promise<PendingClip[]> {
		try {
			if (!await this.adapter.exists(this.path)) return this.list();
			const value: unknown = JSON.parse(await this.adapter.read(this.path));
			this.entries = Array.isArray(value) ? value.filter(isPendingClip) : [];
		} catch { this.entries = []; }
		return this.list();
	}

	list(): PendingClip[] {
		return this.entries.map((entry) => ({ ...entry }));
	}

	get(id: string): PendingClip | undefined {
		const entry = this.entries.find((item) => item.id === id);
		return entry ? { ...entry } : undefined;
	}

	// Adds a clip, or replaces the one of the same post.
	put(entry: PendingClip): Promise<void> {
		this.entries = [...this.entries.filter((item) => item.id !== entry.id), { ...entry }];
		return this.save();
	}

	remove(id: string): Promise<void> {
		if (!this.entries.some((item) => item.id === id)) return this.writing;
		this.entries = this.entries.filter((item) => item.id !== id);
		return this.save();
	}

	private save(): Promise<void> {
		const snapshot = this.list();
		this.writing = this.writing.catch(() => undefined).then(async () => {
			if (snapshot.length) await this.adapter.write(this.path, `${JSON.stringify(snapshot, null, "\t")}\n`);
			else if (await this.adapter.exists(this.path)) await this.adapter.remove(this.path);
		});
		// A failed write only loses the safety net, never the clip itself.
		return this.writing.catch(() => undefined);
	}
}

function isPendingClip(value: unknown): value is PendingClip {
	if (!value || typeof value !== "object") return false;
	const item = record(value);
	return typeof item.id === "string" && /^\d+$/.test(item.id) && typeof item.url === "string" && typeof item.tags === "string"
		&& typeof item.thread === "boolean" && typeof item.attempts === "number"
		&& (item.translationFirst === undefined || typeof item.translationFirst === "boolean")
		&& (item.note === undefined || typeof item.note === "string") && typeof item.added === "string";
}
