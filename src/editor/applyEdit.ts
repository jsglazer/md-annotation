// Applies one queued block edit through the editor that has the note open.
// Kept apart from main.ts, and free of 'obsidian' imports, so it can be tested
// against a minimal stand-in for an EditorView.

import { Transaction } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';

import { minimalChange } from '../core/text';

// The slice of EditorView this needs.
export interface EditableView {
	state: { doc: { toString(): string } };
	dispatch(spec: TransactionSpec): void;
}

// Apply `mutate` through the first view in `views` showing `path`, returning
// false when none does (the caller then writes to the vault instead). Only the
// stretch that actually changed is replaced — every queued mutation rewrites
// the end-of-file block, so the edit is a tail edit and the caret/selection
// upstream never moves — and the transaction is kept out of the undo history:
// the user did not ask for a selector refresh, so ⌘Z must still undo their
// typing.
export function applyThroughEditors<V extends EditableView>(
	views: Iterable<V>,
	pathOf: (view: V) => string | null,
	path: string,
	mutate: (text: string) => string,
): boolean {
	for (const view of views) {
		if (pathOf(view) !== path) continue;
		const current = view.state.doc.toString();
		const change = minimalChange(current, mutate(current));
		// Nothing to do, but the file IS open here — claiming the write stops
		// the vault path from re-writing identical bytes.
		if (change === null) return true;
		view.dispatch({
			changes: change,
			annotations: Transaction.addToHistory.of(false),
		});
		return true;
	}
	return false;
}
