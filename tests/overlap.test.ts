import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../src/core/matcher';
import { findConflictingAnnotation, rangesConflict } from '../src/core/overlap';
import type { Annotation } from '../src/core/types';

function ann(id: string, type: Annotation['type'] = 'highlight'): Annotation {
	return {
		id,
		type,
		category: 'c',
		selector: { exact: 'x', prefix: '', suffix: '' },
		comment: '',
		author: '',
		status: 'open',
		dateCreate: '',
		dateModified: '',
		dateClosed: null,
	};
}

function matched(start: number, end: number): MatchResult {
	return { status: 'matched', start, end, confidence: 1, refreshedSelector: null };
}

describe('rangesConflict — Update017: no annotation inside another', () => {
	it('refuses a selection fully inside an existing highlight', () => {
		expect(rangesConflict(12, 15, 10, 20)).toBe(true);
	});
	it('refuses a selection that encloses an existing highlight', () => {
		expect(rangesConflict(5, 25, 10, 20)).toBe(true);
	});
	it('refuses partial overlap on either side', () => {
		expect(rangesConflict(5, 12, 10, 20)).toBe(true);
		expect(rangesConflict(18, 30, 10, 20)).toBe(true);
	});
	it('allows ranges that only touch at an edge', () => {
		expect(rangesConflict(0, 10, 10, 20)).toBe(false);
		expect(rangesConflict(20, 25, 10, 20)).toBe(false);
	});
	it('refuses a comment caret strictly inside a highlight, allows one at its edges', () => {
		expect(rangesConflict(15, 15, 10, 20)).toBe(true);
		expect(rangesConflict(10, 10, 10, 20)).toBe(false);
		expect(rangesConflict(20, 20, 10, 20)).toBe(false);
	});
	it('refuses a selection that would swallow an existing comment marker', () => {
		expect(rangesConflict(10, 20, 15, 15)).toBe(true);
		expect(rangesConflict(15, 20, 15, 15)).toBe(false);
	});
	it('allows two comment markers at the same spot', () => {
		expect(rangesConflict(15, 15, 15, 15)).toBe(false);
	});
});

describe('findConflictingAnnotation', () => {
	const annotations = [ann('a'), ann('b'), ann('orphan')];
	const outcomes = new Map<string, MatchResult>([
		['a', matched(10, 20)],
		['b', matched(40, 50)],
		['orphan', { status: 'orphaned', reason: 'not-found' }],
	]);

	it('returns the annotation the range conflicts with', () => {
		expect(findConflictingAnnotation(annotations, outcomes, 42, 45)?.id).toBe('b');
	});
	it('returns null when the range is clear', () => {
		expect(findConflictingAnnotation(annotations, outcomes, 25, 35)).toBeNull();
	});
	it('ignores orphans (they have no place in the text)', () => {
		expect(findConflictingAnnotation([ann('orphan')], outcomes, 0, 100)).toBeNull();
	});
	it('ignores the annotation being re-anchored', () => {
		expect(findConflictingAnnotation(annotations, outcomes, 12, 18, 'a')).toBeNull();
		expect(findConflictingAnnotation(annotations, outcomes, 12, 45, 'a')?.id).toBe('b');
	});
});
