// Navigation between the note and the sidebar: jumping from a sidebar entry to
// its text, revealing (and flashing/focusing) the entry for clicked text, the
// cursor-follow "Sync text and sidebar" mode, and opening/toggling the
// sidebar itself. Extracted from main.ts; the plugin delegates to it.

import type { App } from 'obsidian';
import { MarkdownView } from 'obsidian';
import type { EditorView } from '@codemirror/view';

import { nearestAnnotationId } from './core/ordering';
import type { MdAnnotationSettings } from './core/settings';
import { editorViewPath } from './editor/livePreview';
import type { FileAnnotationState } from './state';
import { SIDEBAR_VIEW_TYPE } from './ui/sidebar';

const SYNC_DEBOUNCE_MS = 150;
const TEXT_FLASH_MS = 1200;

// app.commands isn't part of Obsidian's public API surface, so it has no
// typings — used only to invoke the core "Toggle the right sidebar" command
// from toggleSidebar() below (see that method for why).
type AppWithCommands = App & { commands: { executeCommandById(id: string): boolean } };
const TOGGLE_RIGHT_SIDEBAR_COMMAND_ID = 'app:toggle-right-sidebar';

export interface NavigationHost {
	readonly settings: MdAnnotationSettings;
	getState(path: string): FileAnnotationState | null;
	// Re-render the sidebar (and anything else listening for state changes).
	notifyChange(): void;
}

export interface PendingReveal {
	id: string;
	flash: boolean;
	focus: boolean;
}

export class Navigation {
	// A one-shot request the sidebar consumes on its next render: scroll to
	// (and optionally flash/focus) the entry for `id`.
	private pendingReveal: (PendingReveal & { path: string }) | null = null;
	private syncTimer: number | null = null;

	constructor(
		private app: App,
		private host: NavigationHost,
	) {}

	dispose(): void {
		if (this.syncTimer !== null) {
			window.clearTimeout(this.syncTimer);
			this.syncTimer = null;
		}
	}

	// A note was renamed: a reveal still waiting for the sidebar follows it.
	renamePath(oldPath: string, newPath: string): void {
		if (this.pendingReveal?.path === oldPath) this.pendingReveal.path = newPath;
	}

	// Sidebar entry → the annotation in the note. Governed by the General-tab
	// "Sidebar click jumps to text" toggle.
	async jumpToAnnotation(path: string, id: string): Promise<void> {
		if (!this.host.settings.sidebarClickJumpsToText) return;
		const outcome = this.host.getState(path)?.outcomes.get(id);
		if (!outcome || outcome.status !== 'matched') return;

		let view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view || view.file?.path !== path) {
			await this.app.workspace.openLinkText(path, '', false);
			view = this.app.workspace.getActiveViewOfType(MarkdownView);
		}
		if (!view || view.file?.path !== path) return;
		const editor = view.editor;
		const from = editor.offsetToPos(outcome.start);
		const to = editor.offsetToPos(outcome.end);
		editor.setSelection(from, to);
		editor.scrollIntoView({ from, to }, true);
		this.flashAnnotationInText(id);
	}

	// Called when annotated text or a comment marker is clicked in the editor
	// or Reading view: open the sidebar, scroll to the entry, flash it, and
	// focus its comment box. Governed by "Text click jumps to sidebar".
	revealAnnotation(path: string, id: string): void {
		if (!this.host.settings.textClickJumpsToSidebar) return;
		void this.revealInSidebar(path, id, { flash: true, focus: true, activate: true });
	}

	// A gutter card was clicked: scroll the sidebar to the same entry, but only
	// when it is already open. Opening it would move panes around underneath
	// the click, and focusing its comment box would steal the caret from the
	// card the user just clicked into — so this reveals without doing either.
	revealFromGutter(path: string, id: string): void {
		if (!this.hasSidebar()) return;
		void this.revealInSidebar(path, id, { flash: true, focus: false, activate: false });
	}

	// Cursor moved in an editor — when sync is on and the sidebar is open,
	// scroll it to the nearest entry.
	onEditorSelectionChange(view: EditorView): void {
		if (!this.host.settings.syncTextAndSidebar) return;
		const path = editorViewPath(view);
		if (path === null || !this.hasSidebar()) return;
		const offset = view.state.selection.main.head;
		if (this.syncTimer !== null) window.clearTimeout(this.syncTimer);
		this.syncTimer = window.setTimeout(() => {
			this.syncTimer = null;
			const state = this.host.getState(path);
			if (!state) return;
			const id = nearestAnnotationId(state.annotations, state.outcomes, offset);
			if (id) void this.revealInSidebar(path, id, { flash: false, focus: false, activate: false });
		}, SYNC_DEBOUNCE_MS);
	}

	// The matched entry nearest the active editor's cursor (used to scroll the
	// sidebar on open and when sync is switched on).
	nearestToCursor(path: string): string | null {
		const state = this.host.getState(path);
		if (!state) return null;
		let offset = 0;
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view && view.file?.path === path) {
			offset = view.editor.posToOffset(view.editor.getCursor('head'));
		}
		return nearestAnnotationId(state.annotations, state.outcomes, offset);
	}

	async revealInSidebar(
		path: string,
		id: string,
		opts: { flash: boolean; focus: boolean; activate: boolean },
	): Promise<void> {
		this.pendingReveal = { path, id, flash: opts.flash, focus: opts.focus };
		// Only an explicit click from the note brings the sidebar to the front;
		// passive sync/open scrolling must not steal the right panel.
		if (opts.activate) await this.activateSidebar();
		// A newly created sidebar renders in onOpen and consumes the request;
		// an already-open one needs a nudge.
		this.host.notifyChange();
	}

	consumePendingReveal(path: string): PendingReveal | null {
		const reveal = this.pendingReveal;
		if (reveal && reveal.path === path) {
			this.pendingReveal = null;
			return { id: reveal.id, flash: reveal.flash, focus: reveal.focus };
		}
		return null;
	}

	hasSidebar(): boolean {
		return this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE).length > 0;
	}

	// Briefly highlight every rendered occurrence of an annotation in the note.
	// The sidebar also fires it when you click into an entry's Note field — the
	// flash points out where that entry lives in the text.
	flashAnnotationInText(id: string): void {
		const selector = `[data-mdann-id="${CSS.escape(id)}"]`;
		this.app.workspace.iterateAllLeaves((leaf) => {
			for (const el of Array.from(leaf.view.containerEl.querySelectorAll(selector))) {
				const node = el as HTMLElement;
				node.addClass('mdann-flash-text');
				window.setTimeout(() => node.removeClass('mdann-flash-text'), TEXT_FLASH_MS);
			}
		});
	}

	async activateSidebar(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0];
		if (existing) {
			await this.app.workspace.revealLeaf(existing);
			return;
		}
		const leaf = this.app.workspace.getRightLeaf(false);
		if (!leaf) return;
		await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
		await this.app.workspace.revealLeaf(leaf);
	}

	// Ribbon icon / command entry point: closes the sidebar if it's the
	// front-most tab in an expanded right split, otherwise reveals it (same
	// as activateSidebar). Other call sites (new comment, explicit reveal
	// from the note) always want a reveal and must keep calling
	// activateSidebar directly — they must never toggle the sidebar shut.
	async toggleSidebar(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0];
		// getActiveViewOfType tracks keyboard focus, not on-screen visibility —
		// with the editor focused (the common case) it reports null even while
		// the sidebar is plainly showing. offsetParent is null only when the
		// element (or an ancestor) isn't rendered, e.g. a background tab behind
		// another one in the same split, so it reflects real visibility instead.
		const visible =
			existing !== undefined &&
			!this.app.workspace.rightSplit.collapsed &&
			existing.view.containerEl.offsetParent !== null;
		if (visible) {
			// detach() + a manual rightSplit.collapse() (tried in v1.0.16-1.0.18)
			// still left the pane visible in some layouts. Obsidian's own core
			// "Toggle the right sidebar" command is what its native collapse arrow
			// runs, so delegate to it rather than keep reimplementing that
			// collapse ourselves — it leaves the leaf (and any other tabs sharing
			// the split, e.g. Backlinks) intact and just hides the pane.
			(this.app as AppWithCommands).commands.executeCommandById(TOGGLE_RIGHT_SIDEBAR_COMMAND_ID);
			return;
		}
		await this.activateSidebar();
	}
}
