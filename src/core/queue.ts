// Debounced, sequenced single-writer queue for note file updates.
// Pure module: I/O and timers are injected, so the queue's debouncing and
// sequencing behavior is fully unit-testable with a fake scheduler.
//
// Guarantees:
//   - Mutations for one key are coalesced (debounced) and applied in FIFO
//     order in a single read-modify-write.
//   - Writes are strictly sequenced: the next write starts only after the
//     previous one settles, so writes can never overlap or race.

export type Mutation = (text: string) => string;

export interface QueueIO {
	// Atomic read-modify-write of one file (the shell backs this with
	// Vault.process, which has exactly this contract).
	process(key: string, mutate: Mutation): Promise<void>;
}

export interface Scheduler {
	set(fn: () => void, delayMs: number): number;
	clear(handle: number): void;
}

interface PendingEntry {
	mutations: Mutation[];
	timer: number;
}

export class WriteQueue {
	private pending = new Map<string, PendingEntry>();
	// Mutations that have left the debounce window but whose write has not
	// settled yet, per key — still "unwritten" as far as a reader is concerned.
	private inflight = new Map<string, Mutation[][]>();
	// Global write chain — every write appends here, giving strict sequencing.
	private chain: Promise<void> = Promise.resolve();
	private disposed = false;

	constructor(
		private io: QueueIO,
		private delayMs: number,
		private scheduler: Scheduler,
		private onError: (key: string, error: unknown) => void = () => undefined,
	) {}

	// Queue a mutation for `key`. Restarts that key's debounce window.
	request(key: string, mutation: Mutation): void {
		if (this.disposed) return;
		const entry = this.pending.get(key);
		if (entry) {
			entry.mutations.push(mutation);
			this.scheduler.clear(entry.timer);
			entry.timer = this.scheduler.set(() => this.fire(key), this.delayMs);
			return;
		}
		this.pending.set(key, {
			mutations: [mutation],
			timer: this.scheduler.set(() => this.fire(key), this.delayMs),
		});
	}

	// Move everything still waiting for `oldKey` onto `newKey` (a file was
	// renamed inside the debounce window). Without this the timer would fire
	// against a path that no longer exists and the edits would be lost. When
	// `newKey` already has pending work, oldKey's mutations run first — they
	// were requested first.
	rename(oldKey: string, newKey: string): void {
		if (oldKey === newKey) return;
		const entry = this.pending.get(oldKey);
		if (!entry) return;
		this.scheduler.clear(entry.timer);
		this.pending.delete(oldKey);
		const existing = this.pending.get(newKey);
		if (existing) {
			this.scheduler.clear(existing.timer);
			entry.mutations.push(...existing.mutations);
		}
		entry.timer = this.scheduler.set(() => this.fire(newKey), this.delayMs);
		this.pending.set(newKey, entry);
	}

	// Drop everything still waiting for `key` (its file was deleted: there is
	// nothing left to write to, and reporting that as a failed write would
	// only alarm the user who just deleted it).
	discard(key: string): void {
		const entry = this.pending.get(key);
		if (!entry) return;
		this.scheduler.clear(entry.timer);
		this.pending.delete(key);
	}

	// True while `key` has mutations that are queued or being written.
	hasPending(key: string): boolean {
		return this.pending.has(key) || this.inflight.has(key);
	}

	// `text` as it will read once every unwritten mutation for `key` has been
	// applied (in-flight ones first, then the debounced ones, in order). Lets
	// a reader that re-parses the note before the write lands see the edits
	// it has already been promised. Every mutation the plugin queues is a
	// pure, idempotent block rewrite, so applying one here and again on the
	// real write is harmless.
	preview(key: string, text: string): string {
		let out = text;
		for (const batch of this.inflight.get(key) ?? []) for (const m of batch) out = m(out);
		for (const m of this.pending.get(key)?.mutations ?? []) out = m(out);
		return out;
	}

	// Keys with mutations still inside their debounce window.
	pendingKeys(): string[] {
		return [...this.pending.keys()];
	}

	get pendingCount(): number {
		return this.pending.size;
	}

	// Fire all pending debounce windows immediately and wait for every queued
	// write to settle.
	flush(): Promise<void> {
		for (const key of [...this.pending.keys()]) {
			const entry = this.pending.get(key);
			if (entry) this.scheduler.clear(entry.timer);
			this.fire(key);
		}
		return this.chain;
	}

	dispose(): void {
		this.disposed = true;
		for (const entry of this.pending.values()) this.scheduler.clear(entry.timer);
		this.pending.clear();
		this.inflight.clear();
	}

	private fire(key: string): void {
		const entry = this.pending.get(key);
		if (!entry) return;
		this.pending.delete(key);
		const mutations = entry.mutations;
		const combined: Mutation = (text) => mutations.reduce((acc, m) => m(acc), text);
		const batches = this.inflight.get(key) ?? [];
		batches.push(mutations);
		this.inflight.set(key, batches);
		const settle = (): void => {
			const list = this.inflight.get(key);
			if (!list) return;
			const idx = list.indexOf(mutations);
			if (idx !== -1) list.splice(idx, 1);
			if (list.length === 0) this.inflight.delete(key);
		};
		this.chain = this.chain
			.then(() => this.io.process(key, combined))
			.catch((error: unknown) => {
				this.onError(key, error);
			})
			.finally(settle);
	}
}
