// "Copy selection with annotations" / "Paste with annotations". Extracted from
// main.ts; the plugin supplies the note reads and the optimistic placement.

import type { Editor, MarkdownFileInfo, MarkdownView } from 'obsidian';
import { Notice } from 'obsidian';

import { formatTimestamp, generateUniqueIds } from './core/annotation';
import { touchesBlock } from './core/block';
import { findConflictingAnnotation } from './core/overlap';
import type { AnnotationTransfer, PlacedAnnotation } from './core/transfer';
import { buildTransfer, transferToAnnotations } from './core/transfer';
import type { EditorNote } from './editorNote';

export interface ClipboardHost {
	// The note as the editor holds it right now, resolved (see EditorNote).
	readEditorNote(path: string, doc: string): EditorNote;
	// Queue the new annotations and show them at once at their known ranges.
	addPlaced(path: string, placed: ReadonlyArray<PlacedAnnotation>): void;
}

export class AnnotationClipboard {
	// The last "Copy selection with annotations": the copied text plus the
	// annotations covering it. Held in memory only — it is provenance for a
	// paste in this session, not a document, so it deliberately does not
	// survive a restart (and does not cross into another Obsidian window).
	private transfer: AnnotationTransfer | null = null;

	constructor(private host: ClipboardHost) {}

	// Stashes the selected text together with every annotation covering it,
	// and puts the plain text on the system clipboard so an ordinary Ctrl+V
	// still does the obvious thing.
	copy(editor: Editor, ctx: MarkdownView | MarkdownFileInfo): void {
		const path = ctx.file?.path;
		if (path === undefined) return;
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		if (from === to) {
			new Notice('Select some text to copy');
			return;
		}
		const note = this.host.readEditorNote(path, editor.getValue());
		if (to > note.body.length || touchesBlock(note.blockRange, from, to)) {
			new Notice('The annotation block itself cannot be copied with annotations');
			return;
		}

		const transfer = buildTransfer(note.body, placedIn(note), from, to);
		this.transfer = transfer;
		void navigator.clipboard?.writeText(transfer.text).catch(() => undefined);
		const n = transfer.annotations.length;
		new Notice(
			n === 0
				? 'Copied — no annotations in the selection'
				: `Copied with ${n} annotation${n === 1 ? '' : 's'}`,
		);
	}

	// Inserts the stashed text at the cursor and writes its annotations into
	// the destination note, re-anchored against the text as it now reads
	// there. Pasting INTO an existing annotation still pastes the text, but
	// its annotations are left behind — an annotation is never nested inside
	// another one.
	paste(editor: Editor, ctx: MarkdownView | MarkdownFileInfo): void {
		const path = ctx.file?.path;
		if (path === undefined) return;
		const transfer = this.transfer;
		if (!transfer) {
			new Notice('Nothing copied yet — copy a selection with annotations first');
			return;
		}
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		const before = this.host.readEditorNote(path, editor.getValue());
		if (to > before.body.length || touchesBlock(before.blockRange, from, to)) {
			new Notice('Cannot paste into the annotation block');
			return;
		}
		const conflict =
			transfer.annotations.length > 0
				? findConflictingAnnotation(before.annotations, before.outcomes, from, to)
				: null;

		editor.replaceSelection(transfer.text);
		if (conflict) {
			new Notice(
				'Pasted the text only — its annotations would land inside an existing annotation',
			);
			return;
		}

		const after = this.host.readEditorNote(path, editor.getValue());
		const nowMs = Date.now();
		const annotations = transferToAnnotations(transfer, {
			body: after.body,
			insertOffset: from,
			ids: generateUniqueIds(
				transfer.annotations.length,
				nowMs,
				Math.random,
				new Set(after.annotations.map((a) => a.id)),
			),
			nowIso: formatTimestamp(nowMs),
		});
		const placed: PlacedAnnotation[] = [];
		for (const [i, annotation] of annotations.entries()) {
			const carried = transfer.annotations[i];
			if (!carried) continue;
			placed.push({ annotation, start: from + carried.start, end: from + carried.end });
		}
		if (placed.length > 0) this.host.addPlaced(path, placed);

		const n = placed.length;
		new Notice(
			n === 0
				? 'Pasted — no annotations travelled with the text'
				: `Pasted with ${n} annotation${n === 1 ? '' : 's'}`,
		);
	}
}

// Every annotation in the note that currently resolves to a range, paired
// with that range. Orphans have no place in the text to copy from.
function placedIn(note: EditorNote): PlacedAnnotation[] {
	const placed: PlacedAnnotation[] = [];
	for (const annotation of note.annotations) {
		const outcome = note.outcomes.get(annotation.id);
		if (outcome?.status !== 'matched') continue;
		placed.push({ annotation, start: outcome.start, end: outcome.end });
	}
	return placed;
}
