// A note as an editor holds it at this moment, already resolved — what every
// "act on the selection" command (annotate, re-anchor, copy, paste) checks the
// selection against. `body` is ParsedDocument.matchBody, so its offsets are
// document offsets, the same coordinates the editor's selection uses.

import type { BlockRange } from './core/block';
import type { MatchResult } from './core/matcher';
import type { Annotation } from './core/types';

export interface EditorNote {
	body: string;
	blockRange: BlockRange | null;
	annotations: ReadonlyArray<Annotation>;
	outcomes: ReadonlyMap<string, MatchResult>;
}
