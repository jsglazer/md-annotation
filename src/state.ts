// Shared per-file annotation state shape, kept in its own module so the
// editor/UI layers can type against it without importing main.ts.

import type { BlockRange } from './core/block';
import type { MatchResult } from './core/matcher';
import type { Annotation } from './core/types';

export interface FileAnnotationState {
	// The text the outcomes were resolved against: ParsedDocument.matchBody.
	// Its offsets ARE document offsets, so match ranges are usable directly in
	// the editor and in Reading view. Normally that is simply the text above
	// the end-of-file block. When text has been typed (or synced) BELOW the
	// block it is the whole document with the block blanked to spaces, so
	// annotations in that tail still land on the right characters; the next
	// write moves the tail text above the block again.
	body: string;
	// Where the block sits in the document, or null when there is none.
	blockRange: BlockRange | null;
	annotations: Annotation[];
	unparseable: string[];
	outcomes: Map<string, MatchResult>;
}

// Whether `doc` is still the text `state` was resolved from (outside the
// block, whose characters `body` may have blanked). Offsets from `state` are
// only safe to paint into `doc` while this holds.
export function stateDescribes(state: FileAnnotationState, doc: string): boolean {
	const block = state.blockRange;
	if (block !== null && state.body.length === doc.length && state.body.length > block.end) {
		return (
			doc.slice(0, block.start) === state.body.slice(0, block.start) &&
			doc.slice(block.end) === state.body.slice(block.end)
		);
	}
	return doc.slice(0, state.body.length) === state.body;
}
