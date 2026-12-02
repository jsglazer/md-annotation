// Orphan bookkeeping and prompting, separated from the plugin shell so it can
// be tested with a fake clock. Pure: timers come in through a Scheduler and
// the prompt itself is a callback, so nothing here touches Obsidian.

import type { MatchResult } from './matcher';
import type { Scheduler } from './queue';
import type { Annotation } from './types';

// THE orphan predicate — the one place that decides it. No outcome at all
// counts as orphaned (the annotation has never been placed).
export function isOrphaned(outcome: MatchResult | undefined): boolean {
	return !outcome || outcome.status === 'orphaned';
}

export function orphanIds(
	annotations: ReadonlyArray<Annotation>,
	outcomes: ReadonlyMap<string, MatchResult>,
): string[] {
	return annotations.filter((a) => isOrphaned(outcomes.get(a.id))).map((a) => a.id);
}

// Diffs each resolution's orphans against the previous one for the same path
// to find the ones that JUST broke, and starts (or extends) a settle timer for
// them. An annotation that comes back before the timer fires is dropped from
// the pending set, so ordinary editing is silent. When the timer fires,
// `onSettled` receives the path and the ids still waiting.
export class OrphanTracker {
	private known = new Map<string, Set<string>>();
	private pending = new Map<string, Set<string>>();
	private timers = new Map<string, number>();

	constructor(
		private scheduler: Scheduler,
		private delayMs: number,
		private enabled: () => boolean,
		private onSettled: (path: string, ids: string[]) => void,
	) {}

	track(
		path: string,
		annotations: ReadonlyArray<Annotation>,
		outcomes: ReadonlyMap<string, MatchResult>,
	): void {
		const nowOrphaned = new Set(orphanIds(annotations, outcomes));
		const previously = this.known.get(path);
		this.known.set(path, nowOrphaned);

		if (!this.enabled()) return;
		// First sight of a note: everything already broken on disk is history,
		// not something that just happened, so it is recorded without prompting.
		if (previously === undefined) return;

		const pending = this.pending.get(path) ?? new Set<string>();
		// Anything that healed (or was deleted) stops waiting to be announced.
		for (const id of [...pending]) {
			if (!nowOrphaned.has(id)) pending.delete(id);
		}
		for (const id of nowOrphaned) {
			if (!previously.has(id)) pending.add(id);
		}
		this.clearTimer(path);
		if (pending.size === 0) {
			this.pending.delete(path);
			return;
		}
		this.pending.set(path, pending);
		this.timers.set(
			path,
			this.scheduler.set(() => {
				this.timers.delete(path);
				const ids = [...(this.pending.get(path) ?? [])];
				this.pending.delete(path);
				if (ids.length > 0) this.onSettled(path, ids);
			}, this.delayMs),
		);
	}

	// The ids were deleted on purpose — they are no longer "known orphans".
	drop(path: string, ids: Iterable<string>): void {
		const known = this.known.get(path);
		const pending = this.pending.get(path);
		for (const id of ids) {
			known?.delete(id);
			pending?.delete(id);
		}
	}

	forget(path: string): void {
		this.clearTimer(path);
		this.pending.delete(path);
		this.known.delete(path);
	}

	// A renamed note keeps its history: what was already orphaned stays
	// "already known", and a prompt still waiting moves with it.
	rename(oldPath: string, newPath: string): void {
		if (oldPath === newPath) return;
		const known = this.known.get(oldPath);
		const pending = this.pending.get(oldPath);
		const hadTimer = this.timers.has(oldPath);
		this.forget(oldPath);
		this.forget(newPath);
		if (known) this.known.set(newPath, known);
		if (pending && pending.size > 0) {
			this.pending.set(newPath, pending);
			if (hadTimer) {
				this.timers.set(
					newPath,
					this.scheduler.set(() => {
						this.timers.delete(newPath);
						const ids = [...(this.pending.get(newPath) ?? [])];
						this.pending.delete(newPath);
						if (ids.length > 0) this.onSettled(newPath, ids);
					}, this.delayMs),
				);
			}
		}
	}

	dispose(): void {
		for (const timer of this.timers.values()) this.scheduler.clear(timer);
		this.timers.clear();
		this.pending.clear();
		this.known.clear();
	}

	private clearTimer(path: string): void {
		const timer = this.timers.get(path);
		if (timer !== undefined) {
			this.scheduler.clear(timer);
			this.timers.delete(path);
		}
	}
}
