import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../src/core/matcher';
import { OrphanTracker, isOrphaned, orphanIds } from '../src/core/orphans';
import type { Scheduler } from '../src/core/queue';
import type { Annotation } from '../src/core/types';

class FakeScheduler implements Scheduler {
	private timers = new Map<number, { fn: () => void; due: number }>();
	private nextId = 1;
	private now = 0;
	set(fn: () => void, delayMs: number): number {
		const id = this.nextId++;
		this.timers.set(id, { fn, due: this.now + delayMs });
		return id;
	}
	clear(handle: number): void {
		this.timers.delete(handle);
	}
	advance(ms: number): void {
		this.now += ms;
		for (const [id, t] of [...this.timers.entries()]) {
			if (t.due <= this.now && this.timers.has(id)) {
				this.timers.delete(id);
				t.fn();
			}
		}
	}
	get size(): number {
		return this.timers.size;
	}
}

function ann(id: string): Annotation {
	return {
		id,
		type: 'highlight',
		category: '',
		selector: { exact: id, prefix: '', suffix: '' },
		comment: '',
		author: '',
		status: 'open',
		dateCreate: '',
		dateModified: '',
		dateClosed: null,
	};
}
const OK: MatchResult = { status: 'matched', start: 0, end: 1, confidence: 1, refreshedSelector: null };
const LOST: MatchResult = { status: 'orphaned', reason: 'not-found' };

function setup(enabled = true) {
	const scheduler = new FakeScheduler();
	const prompts: Array<{ path: string; ids: string[] }> = [];
	const tracker = new OrphanTracker(scheduler, 4000, () => enabled, (path, ids) => prompts.push({ path, ids }));
	return { scheduler, prompts, tracker };
}

describe('isOrphaned / orphanIds — the single orphan predicate', () => {
	it('treats a missing outcome as orphaned', () => {
		expect(isOrphaned(undefined)).toBe(true);
		expect(isOrphaned(LOST)).toBe(true);
		expect(isOrphaned(OK)).toBe(false);
	});
	it('lists orphan ids in annotation order', () => {
		const outcomes = new Map([['a', OK], ['b', LOST]]);
		expect(orphanIds([ann('a'), ann('b'), ann('c')], outcomes)).toEqual(['b', 'c']);
	});
});

describe('OrphanTracker', () => {
	const all = [ann('a'), ann('b')];

	it('stays silent on first sight of a note', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('n.md', all, new Map([['a', LOST], ['b', OK]]));
		scheduler.advance(10000);
		expect(prompts).toEqual([]);
	});

	it('prompts for a NEW orphan once the text settles', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('n.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('n.md', all, new Map([['a', LOST], ['b', OK]]));
		scheduler.advance(3999);
		expect(prompts).toEqual([]);
		scheduler.advance(1);
		expect(prompts).toEqual([{ path: 'n.md', ids: ['a'] }]);
	});

	it('cancels when the annotation re-matches before the timer', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('n.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('n.md', all, new Map([['a', LOST], ['b', OK]]));
		tracker.track('n.md', all, new Map([['a', OK], ['b', OK]]));
		scheduler.advance(5000);
		expect(prompts).toEqual([]);
		expect(scheduler.size).toBe(0);
	});

	it('does nothing when prompting is switched off', () => {
		const { scheduler, prompts, tracker } = setup(false);
		tracker.track('n.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('n.md', all, new Map([['a', LOST], ['b', OK]]));
		scheduler.advance(5000);
		expect(prompts).toEqual([]);
	});

	it('moves a waiting prompt with a renamed note', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('old.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('old.md', all, new Map([['a', LOST], ['b', OK]]));
		tracker.rename('old.md', 'new.md');
		scheduler.advance(5000);
		expect(prompts).toEqual([{ path: 'new.md', ids: ['a'] }]);
	});

	it('keeps known orphans known across a rename (no re-prompt)', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('old.md', all, new Map([['a', LOST], ['b', OK]]));
		tracker.rename('old.md', 'new.md');
		tracker.track('new.md', all, new Map([['a', LOST], ['b', OK]]));
		scheduler.advance(5000);
		expect(prompts).toEqual([]);
	});

	it('drop() removes deleted ids from the pending prompt', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('n.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('n.md', all, new Map([['a', LOST], ['b', LOST]]));
		tracker.drop('n.md', ['a']);
		scheduler.advance(5000);
		expect(prompts).toEqual([{ path: 'n.md', ids: ['b'] }]);
	});

	it('forget() and dispose() cancel everything', () => {
		const { scheduler, prompts, tracker } = setup();
		tracker.track('n.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('n.md', all, new Map([['a', LOST], ['b', OK]]));
		tracker.forget('n.md');
		tracker.track('m.md', all, new Map([['a', OK], ['b', OK]]));
		tracker.track('m.md', all, new Map([['a', LOST], ['b', OK]]));
		tracker.dispose();
		scheduler.advance(5000);
		expect(prompts).toEqual([]);
	});
});
