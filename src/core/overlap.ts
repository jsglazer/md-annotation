// "Do not apply a new annotation inside an existing annotation." Pure range
// arithmetic over resolved outcomes — no 'obsidian', no DOM.
//
// A new annotation [from, to] is refused when it would nest with, or partly
// cover, an annotation already placed in the note:
//   - range vs range:  any overlap at all (inside, enclosing, or partial);
//   - caret vs range:  a comment caret strictly inside an existing highlight;
//   - range vs caret:  a selection that would swallow an existing comment
//                      marker strictly inside it.
// Touching at an edge is not overlap: a highlight may start where another
// ends, and a marker may sit right at a highlight's boundary.

import type { MatchResult } from './matcher';
import type { Annotation } from './types';

export function rangesConflict(from: number, to: number, start: number, end: number): boolean {
	const newPoint = from === to;
	const oldPoint = start === end;
	if (newPoint && oldPoint) return false;
	if (newPoint) return from > start && from < end;
	if (oldPoint) return start > from && start < to;
	return from < end && to > start;
}

// The first placed annotation [from, to] would conflict with, or null.
// `ignoreId` skips one annotation (re-anchoring an annotation must not be
// refused because of where that same annotation sits now).
export function findConflictingAnnotation(
	annotations: ReadonlyArray<Annotation>,
	outcomes: ReadonlyMap<string, MatchResult>,
	from: number,
	to: number,
	ignoreId: string | null = null,
): Annotation | null {
	for (const annotation of annotations) {
		if (annotation.id === ignoreId) continue;
		const outcome = outcomes.get(annotation.id);
		if (outcome?.status !== 'matched') continue;
		if (rangesConflict(from, to, outcome.start, outcome.end)) return annotation;
	}
	return null;
}
