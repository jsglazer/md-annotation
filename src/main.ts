// Plugin shell: wires the pure core (matching, block parsing, write queue)
// to Obsidian. All decision logic lives in src/core/; this file only injects
// App/Vault/Workspace, timers, and randomness at the boundary.

import type { Editor, MarkdownFileInfo, TFile } from 'obsidian';
import { MarkdownView, Notice, Plugin } from 'obsidian';
import type { EditorView } from '@codemirror/view';

import type { MdAnnotationAPI } from './api';
import { createApi } from './api';
import { AnnotationClipboard } from './clipboard';
import { createAnnotation, formatTimestamp, generateUniqueIds } from './core/annotation';
import {
	BLOCK_OPEN,
	parseDocument,
	touchesBlock,
	removeAnnotation,
	removeAnnotations,
	normalizeBlock,
	removeUnparseableLine,
	renameAnnotationCategory,
	updateAnnotation,
	upsertAnnotation,
} from './core/block';
import type { MatchResult } from './core/matcher';
import { ResolveCache, captureSelector, repairSelector, resolveSelectors } from './core/matcher';
import { OrphanTracker, isOrphaned, orphanIds } from './core/orphans';
import { findConflictingAnnotation } from './core/overlap';
import type { Scheduler } from './core/queue';
import { WriteQueue } from './core/queue';
import type { MdAnnotationSettings } from './core/settings';
import { isUnsafeKey, normalizeSettings, usableCategoryNames } from './core/settings';
import { excerpt } from './core/text';
import type { PlacedAnnotation } from './core/transfer';
import type { Annotation, AnnotationType, TextQuoteSelector } from './core/types';
import { applyThroughEditors } from './editor/applyEdit';
import { EditorGutter } from './editor/gutterLayer';
import {
	applyEditorDecorations,
	buildEditorExtension,
	editorViewPath,
	isEmbeddedEditorView,
} from './editor/livePreview';
import { ReadingGutter } from './editor/readingGutter';
import { createReadingPostProcessor, paintLivePreviewTables, sweepHighlightSpans } from './editor/readingView';
import type { EditorNote } from './editorNote';
import { Navigation } from './navigation';
import type { PendingReveal } from './navigation';
import { MdAnnotationSettingTab } from './settingsTab';
import type { FileAnnotationState } from './state';
import { stateDescribes } from './state';
import { CategorySuggestModal } from './ui/categorySuggest';
import type { SidebarHost } from './ui/sidebar';
import { AnnotationSidebarView, SIDEBAR_VIEW_TYPE } from './ui/sidebar';
import { ToolbarHighlighter } from './ui/toolbarHighlight';

const WRITE_DEBOUNCE_MS = 500;
const DISK_REFRESH_DEBOUNCE_MS = 400;
// An annotation orphans transiently all the time — deleting a word before
// retyping it, a paste that lands in two steps. The prompt waits this long for
// the text to settle, and cancels if the annotation re-matches meanwhile.
const ORPHAN_PROMPT_DELAY_MS = 4000;
// The orphan Notice expires on its own, and expiry means "keep": the only
// destructive path is the button inside it.
const ORPHAN_NOTICE_MS = 20000;
// Reading view renders section by section, so a note produces a burst of
// post-processor calls; the gutter only needs one pass once they settle.
const READING_GUTTER_DEBOUNCE_MS = 60;
// Note Toolbar renders its own DOM per leaf/file/mode. A short delay lets that
// finish first — handler order across two separate plugins is not guaranteed.
const TOOLBAR_HIGHLIGHT_DELAY_MS = 50;

// A quote is shortened to this for a one-line Notice.
const EXCERPT_LENGTH = 48;

const windowScheduler: Scheduler = {
	set: (fn, ms) => window.setTimeout(fn, ms),
	clear: (handle) => window.clearTimeout(handle),
};

export default class MdAnnotationPlugin extends Plugin implements SidebarHost {
	settings: MdAnnotationSettings = normalizeSettings(null);
	queue!: WriteQueue;
	// Public query API for dataviewjs / datacorejs blocks — see src/api.ts.
	api!: MdAnnotationAPI;

	private states = new Map<string, FileAnnotationState>();
	private editors = new Set<EditorView>();
	// One margin gutter per open editor, created and torn down with it.
	private gutters = new Map<EditorView, EditorGutter>();
	// The same cards for Reading view, one per markdown leaf currently in
	// preview mode (keyed by the view's own container element, which outlives
	// the preview DOM that Obsidian rebuilds on every re-render).
	private readingGutters = new Map<HTMLElement, ReadingGutter>();
	private readingGutterTimer: number | null = null;
	// Bumped by every decoration pass; a Live Preview table cell painted under
	// an older value is repainted (see paintLivePreviewTables).
	private tablePaintGeneration = 0;
	// Recolours the Note Toolbar items bound to the two gutter toggles and the
	// "Text click jumps to sidebar" toggle.
	private toolbarHighlighter!: ToolbarHighlighter;
	private editorTimers = new Map<EditorView, number>();
	private diskTimers = new Map<string, number>();
	// Bumped every time a path's state is rebuilt. An async refresh that read
	// the note before an await compares it afterwards, so an older snapshot
	// never replaces state a newer one (e.g. an editor resolve) produced.
	private stateGen = new Map<string, number>();
	// Per-path memo of selectors that came out orphaned against an unchanged
	// body, so re-resolving after every block write skips the fuzzy scan.
	private resolveCaches = new Map<string, ResolveCache>();
	// Orphan prompting: which ids were already orphaned the last time a note
	// resolved (so only a NEW orphan prompts), and the settle timers.
	private orphans!: OrphanTracker;
	// The note each orphan Notice that is still on screen acts on. Kept as a
	// mutable holder so a rename while the Notice is up retargets its Delete.
	private orphanNoticeTargets = new Set<{ path: string }>();
	private changeListeners = new Set<() => void>();
	private nav!: Navigation;
	private clipboard!: AnnotationClipboard;
	// Paths whose already-rendered Reading view has been re-rendered once after
	// annotations first loaded (fixes formatting not appearing until a toggle).
	private initialRendered = new Set<string>();
	// Category names that currently have a generated "Apply - <name>" command,
	// so syncCategoryCommands can diff against settings and add/remove as they
	// change.
	private categoryCommandNames = new Set<string>();

	async onload(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
		this.api = createApi(
			this.app.vault,
			() => Object.keys(this.settings.categoryStyles),
			// Notes the plugin already has parsed answer from its own state,
			// which includes edits still in the write queue and unsaved editor
			// text — so a dataview table agrees with the sidebar.
			(path) => this.states.get(path)?.annotations ?? null,
		);

		this.queue = new WriteQueue(
			{
				process: async (path, mutate) => {
					// An editor that has the note open owns its text: writing to
					// disk underneath it is what makes Obsidian announce "File
					// modified externally, merging changes automatically" every
					// time a selector self-heals while you type near an
					// annotation. Applying the same edit through that editor is
					// the same result with nothing to merge.
					if (applyThroughEditors(this.editors, editorViewPath, path, mutate)) return;
					const file = this.app.vault.getFileByPath(path);
					// Renames re-key the queue, so this means the note is gone
					// (deleted, or moved outside anything we were told about).
					// Never drop the edits silently: say so through onError.
					if (!file) throw new Error(`note not found: ${path}`);
					await this.app.vault.process(file, mutate);
				},
			},
			WRITE_DEBOUNCE_MS,
			windowScheduler,
			(key, error) => {
				console.error('MD Annotation: write failed', key, error);
				new Notice(`MD Annotation: failed to write ${key}`);
			},
		);
		this.orphans = new OrphanTracker(
			windowScheduler,
			ORPHAN_PROMPT_DELAY_MS,
			() => this.settings.promptOnNewOrphan,
			(path, ids) => this.promptForOrphans(path, ids),
		);
		this.nav = new Navigation(this.app, this);
		this.clipboard = new AnnotationClipboard({
			readEditorNote: (path, doc) => this.readEditorNote(path, doc),
			addPlaced: (path, placed) => this.addPlaced(path, placed),
		});

		this.registerEditorExtension(buildEditorExtension(this));
		this.registerMarkdownPostProcessor(createReadingPostProcessor(this));
		this.registerView(SIDEBAR_VIEW_TYPE, (leaf) => new AnnotationSidebarView(leaf, this));
		this.addSettingTab(new MdAnnotationSettingTab(this.app, this));
		this.addRibbonIcon('highlighter', 'Toggle annotation sidebar', () => {
			void this.toggleSidebar();
		});

		// One command covers both cases: with a selection it adds an annotation
		// (highlight), without one it inserts a comment marker at the cursor.
		this.addCommand({
			id: 'annotate',
			name: 'Annotate',
			icon: 'highlighter',
			editorCallback: (editor, ctx) => {
				this.annotateOrComment(editor, ctx);
			},
		});
		this.addCommand({
			id: 'open-sidebar',
			name: 'Toggle annotation sidebar',
			icon: 'panel-right',
			callback: () => {
				void this.toggleSidebar();
			},
		});
		this.addCommand({
			id: 'toggle-sync',
			name: 'Sync text and sidebar',
			icon: 'arrow-left-right',
			callback: () => {
				// The command and the General-tab toggle are one persisted state.
				this.settings.syncTextAndSidebar = !this.settings.syncTextAndSidebar;
				void this.saveSettings();
				new Notice(`Text/sidebar sync ${this.settings.syncTextAndSidebar ? 'on' : 'off'}`);
				if (this.settings.syncTextAndSidebar && this.hasSidebar()) {
					const file = this.activeMarkdownFile();
					if (file) {
						const nearest = this.nearestToCursor(file.path);
						if (nearest) {
							void this.nav.revealInSidebar(file.path, nearest, {
								flash: false,
								focus: false,
								activate: false,
							});
						}
					}
				}
			},
		});
		this.addCommand({
			id: 'toggle-text-click-jump',
			name: 'Text click jumps to sidebar',
			icon: 'mouse-pointer-click',
			callback: () => {
				// The command and the General-tab toggle are one persisted state.
				this.settings.textClickJumpsToSidebar = !this.settings.textClickJumpsToSidebar;
				void this.saveSettings();
				new Notice(
					`Text click jump to sidebar ${this.settings.textClickJumpsToSidebar ? 'on' : 'off'}`,
				);
			},
		});
		this.addCommand({
			// Command ids are what user hotkeys bind to, so they keep their
			// pre-1.0.20 spelling even though the visible names now say "colors".
			id: 'toggle-annotation-formats',
			name: 'Show/hide annotation colors',
			callback: () => {
				this.settings.annotationFormattingEnabled = !this.settings.annotationFormattingEnabled;
				void this.saveSettings();
				new Notice(
					`Annotation colors ${this.settings.annotationFormattingEnabled ? 'shown' : 'hidden'}`,
				);
			},
		});
		this.addCommand({
			id: 'toggle-comment-formats',
			name: 'Show/hide comment colors',
			callback: () => {
				this.settings.commentsFormattingEnabled = !this.settings.commentsFormattingEnabled;
				void this.saveSettings();
				new Notice(
					`Comment colors ${this.settings.commentsFormattingEnabled ? 'shown' : 'hidden'}`,
				);
			},
		});

		this.addCommand({
			id: 'toggle-annotation-block',
			name: 'Show/hide the annotation block',
			icon: 'code',
			callback: () => {
				this.settings.hideAnnotationBlock = !this.settings.hideAnnotationBlock;
				void this.saveSettings();
				new Notice(
					`Annotation block ${this.settings.hideAnnotationBlock ? 'hidden' : 'shown'}`,
				);
			},
		});
		this.addCommand({
			id: 'toggle-body-end-line',
			name: 'Show/hide the end-of-text line',
			icon: 'minus',
			callback: () => {
				this.settings.bodyEndLineEnabled = !this.settings.bodyEndLineEnabled;
				void this.saveSettings();
				new Notice(
					`End-of-text line ${this.settings.bodyEndLineEnabled ? 'shown' : 'hidden'}`,
				);
			},
		});

		// The two gutter toggles are persisted settings, so command and settings
		// dropdown are one state (as with the sync toggle above).
		this.addCommand({
			id: 'toggle-annotation-gutter',
			name: 'Show/hide annotations in the gutter',
			icon: 'panel-right',
			callback: () => {
				this.settings.gutterAnnotationsEnabled = !this.settings.gutterAnnotationsEnabled;
				void this.saveSettings();
				new Notice(
					`Annotations in the gutter ${this.settings.gutterAnnotationsEnabled ? 'shown' : 'hidden'}`,
				);
			},
		});
		this.addCommand({
			id: 'toggle-comment-gutter',
			name: 'Show/hide comments in the gutter',
			icon: 'message-square',
			callback: () => {
				this.settings.gutterCommentsEnabled = !this.settings.gutterCommentsEnabled;
				void this.saveSettings();
				new Notice(
					`Comments in the gutter ${this.settings.gutterCommentsEnabled ? 'shown' : 'hidden'}`,
				);
			},
		});

		this.addCommand({
			id: 'copy-with-annotations',
			name: 'Copy selection with annotations',
			icon: 'copy',
			editorCallback: (editor, ctx) => {
				this.clipboard.copy(editor, ctx);
			},
		});
		this.addCommand({
			id: 'paste-with-annotations',
			name: 'Paste with annotations',
			icon: 'clipboard-paste',
			editorCallback: (editor, ctx) => {
				this.clipboard.paste(editor, ctx);
			},
		});

		// One "Apply - <name>" command per category, kept in sync as they change.
		this.syncCategoryCommands();

		this.registerEvent(
			this.app.workspace.on('editor-menu', (menu, editor, ctx) => {
				const hasSelection = editor.getSelection() !== '';
				menu.addItem((item) =>
					item
						.setTitle(hasSelection ? 'Annotate selection' : 'Insert comment')
						.setIcon(hasSelection ? 'highlighter' : 'message-square')
						.onClick(() => {
							this.annotateOrComment(editor, ctx);
						}),
				);
			}),
		);

		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				if (!this.states.has(file.path)) return;
				this.scheduleDiskRefresh(file.path);
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				this.onRename(oldPath, file.path);
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				this.queue.discard(file.path);
				this.forgetPath(file.path);
				this.notifyChange();
			}),
		);
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				if (file && file.extension === 'md') void this.ensureFileState(file.path);
				this.notifyChange();
			}),
		);

		// Reading-view gutters and the Note Toolbar highlight both follow the
		// workspace rather than any one file: a leaf switching between Reading
		// and editing modes, a new pane, or a popout window all change what
		// exists to decorate.
		this.toolbarHighlighter = new ToolbarHighlighter(this.app, () => [
			{
				highlight: this.settings.gutterAnnotationsToolbar,
				active: this.settings.gutterAnnotationsEnabled,
			},
			{
				highlight: this.settings.gutterCommentsToolbar,
				active: this.settings.gutterCommentsEnabled,
			},
			{
				highlight: this.settings.textClickJumpToolbar,
				active: this.settings.textClickJumpsToSidebar,
			},
		]);
		const onWorkspaceChange = (): void => {
			this.scheduleReadingGutterSync();
			window.setTimeout(() => this.toolbarHighlighter.refresh(), TOOLBAR_HIGHLIGHT_DELAY_MS);
		};
		this.registerEvent(this.app.workspace.on('layout-change', onWorkspaceChange));
		this.registerEvent(this.app.workspace.on('active-leaf-change', onWorkspaceChange));
		this.registerEvent(this.app.workspace.on('css-change', onWorkspaceChange));
		this.app.workspace.onLayoutReady(onWorkspaceChange);
	}

	onunload(): void {
		for (const timer of this.editorTimers.values()) window.clearTimeout(timer);
		this.editorTimers.clear();
		for (const timer of this.diskTimers.values()) window.clearTimeout(timer);
		this.diskTimers.clear();
		this.orphans.dispose();
		this.orphanNoticeTargets.clear();
		this.nav.dispose();
		if (this.readingGutterTimer !== null) {
			window.clearTimeout(this.readingGutterTimer);
			this.readingGutterTimer = null;
		}
		// Gutter layers live in the editor's own DOM, so they outlive the plugin
		// unless torn down here (detachEditor covers the normal editor-close path).
		for (const gutter of this.gutters.values()) gutter.destroy();
		this.gutters.clear();
		for (const gutter of this.readingGutters.values()) gutter.destroy();
		this.readingGutters.clear();
		this.toolbarHighlighter?.clear();
		// Persist anything still debouncing, then stop the queue.
		void this.queue.flush().finally(() => this.queue.dispose());
		// Remove any highlight spans/markers still in rendered previews (render
		// children belong to the renderer's lifecycle, not the plugin's, so
		// they would otherwise linger until the next re-render). Sweeping via
		// leaves also covers popout windows.
		this.app.workspace.iterateAllLeaves((leaf) => {
			sweepHighlightSpans(leaf.view.containerEl);
		});
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		// A category may have been added, renamed, or deleted — reconcile commands.
		this.syncCategoryCommands();
		for (const view of this.editors) this.decorate(view);
		this.rerenderPreviews();
		this.toolbarHighlighter?.refresh();
		this.notifyChange();
	}

	// ── Per-category commands ("Apply - <name>", one per category) ───────────
	//
	// Registered dynamically so a category added in the settings tab immediately
	// gains its own command — which also lets a Note Toolbar JavaScript item
	// build a live "apply category" menu via ntb.menu() (see README). Removed or
	// renamed categories have their stale command torn down. addCommand prefixes
	// the id with the plugin id; removeCommand needs that full prefixed id.
	private categoryCommandId(categoryName: string): string {
		return `apply-${categoryName}`;
	}

	private syncCategoryCommands(): void {
		const current = new Set(Object.keys(this.settings.categoryStyles));
		for (const name of current) {
			if (this.categoryCommandNames.has(name)) continue;
			this.addCommand({
				id: this.categoryCommandId(name),
				name: `Apply - ${name}`,
				icon: 'highlighter',
				editorCheckCallback: (checking, editor, ctx) => {
					// Offered only while the category still exists (guards the brief
					// window between a delete and the next sync).
					if (!this.settings.categoryStyles[name]) return false;
					if (checking) return true;
					this.applyNamedCategory(editor, ctx, name);
					return true;
				},
			});
			this.categoryCommandNames.add(name);
		}
		for (const name of [...this.categoryCommandNames]) {
			if (current.has(name)) continue;
			this.removeCommand(`${this.manifest.id}:${this.categoryCommandId(name)}`);
			this.categoryCommandNames.delete(name);
		}
	}

	// Selection → highlight with this category; bare cursor → comment carrying it
	// (the marker then renders in that category's color).
	private applyNamedCategory(
		editor: Editor,
		ctx: MarkdownView | MarkdownFileInfo,
		categoryName: string,
	): void {
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		const type: AnnotationType = from === to ? 'comment' : 'highlight';
		this.addAnnotationFromEditor(editor, ctx, type, categoryName);
	}

	// ── Per-file state ───────────────────────────────────────────────────────

	getState(path: string): FileAnnotationState | null {
		return this.states.get(path) ?? null;
	}

	async ensureFileState(path: string): Promise<FileAnnotationState | null> {
		const cached = this.states.get(path);
		if (cached) return cached;
		const file = this.app.vault.getFileByPath(path);
		if (!file || file.extension !== 'md') return null;
		const gen = this.stateGen.get(path) ?? 0;
		const doc = await this.app.vault.cachedRead(file);
		// Something (an editor resolve, another ensureFileState) built this
		// note's state while the read was in flight — that state is newer
		// than the snapshot just read, so keep it.
		const fresh = this.states.get(path);
		if (fresh && (this.stateGen.get(path) ?? 0) !== gen) return fresh;
		const state = this.setStateFromDoc(path, doc);
		// The Reading view's post-processor may have already rendered this note
		// before its annotations were parsed (so nothing was highlighted). Now
		// that state exists, re-render the preview once so formatting appears
		// without needing a manual toggle.
		this.scheduleInitialPreviewRender(path);
		return state;
	}

	private scheduleInitialPreviewRender(path: string): void {
		if (this.initialRendered.has(path)) return;
		this.initialRendered.add(path);
		window.setTimeout(() => this.rerenderPreviewsForPath(path), 0);
	}

	private rerenderPreviewsForPath(path: string): void {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.getMode() === 'preview' && view.file?.path === path) {
				view.previewMode.rerender(true);
			}
		}
	}

	// Parse + resolve one document snapshot, persist self-healed selectors,
	// and cache the result.
	//
	// The snapshot is first run through every block edit still waiting in the
	// write queue for this note. A re-resolve that lands inside the 500 ms
	// write debounce — typing right after adding a highlight, toggling a
	// status, or deleting — would otherwise rebuild state from text that does
	// not contain the change yet, and the edit would visibly revert until the
	// write landed.
	private setStateFromDoc(path: string, snapshot: string): FileAnnotationState {
		const doc = this.queue.hasPending(path) ? this.queue.preview(path, snapshot) : snapshot;
		const parsed = parseDocument(doc);

		// The category field was spelled "format" before v1.0.20. Reading is
		// transparent either way, so this only rewrites the block's spelling —
		// once, the first time the note is parsed — rather than leaving notes
		// split across two vocabularies forever.
		if (parsed.legacyCategoryKey) {
			this.queue.request(path, (text) => normalizeBlock(text));
		}

		let cache = this.resolveCaches.get(path);
		if (!cache) {
			cache = new ResolveCache();
			this.resolveCaches.set(path, cache);
		}
		const outcomes = resolveSelectors(
			parsed.matchBody,
			parsed.annotations.map((a) => ({ id: a.id, selector: a.selector })),
			cache,
		);

		// Self-healing: persist refreshed selectors from high-confidence
		// non-exact matches through the write queue. The in-memory selector is
		// updated first so re-resolution cannot re-enqueue the same refresh.
		for (const annotation of parsed.annotations) {
			const outcome = outcomes.get(annotation.id);
			if (outcome?.status === 'matched' && outcome.refreshedSelector) {
				const refreshed = outcome.refreshedSelector;
				annotation.selector = refreshed;
				this.queue.request(path, (text) =>
					updateAnnotation(text, annotation.id, { selector: refreshed }),
				);
			}
		}

		// Opt-in orphan repair, running the same relaxed pass the sidebar's
		// "Fix orphans" button runs. Off by default: an orphan you can see and
		// fix beats a highlight that moved without being asked to.
		if (this.settings.autoRepairOrphans) {
			this.repairOrphans(parsed.matchBody, parsed.annotations, outcomes, path);
		}

		// Prompting reads the outcomes AFTER any repair, so an orphan that the
		// automatic pass just re-anchored never announces itself.
		this.orphans.track(path, parsed.annotations, outcomes);

		const state: FileAnnotationState = {
			body: parsed.matchBody,
			blockRange: parsed.blockRange,
			annotations: parsed.annotations,
			unparseable: parsed.unparseable,
			outcomes,
		};
		this.states.set(path, state);
		this.stateGen.set(path, (this.stateGen.get(path) ?? 0) + 1);
		this.notifyChange();
		return state;
	}

	private scheduleDiskRefresh(path: string): void {
		const existing = this.diskTimers.get(path);
		if (existing !== undefined) window.clearTimeout(existing);
		this.diskTimers.set(
			path,
			window.setTimeout(() => {
				this.diskTimers.delete(path);
				// An open editor is the source of truth for its own file; its
				// doc-change pipeline will re-resolve instead.
				if (this.hasEditorFor(path)) return;
				void (async () => {
					const file = this.app.vault.getFileByPath(path);
					if (!file) return;
					const gen = this.stateGen.get(path) ?? 0;
					const doc = await this.app.vault.cachedRead(file);
					// A newer state arrived while reading (an editor opened the
					// note and resolved it) — the disk snapshot is the older one.
					if ((this.stateGen.get(path) ?? 0) !== gen || this.hasEditorFor(path)) return;
					this.setStateFromDoc(path, doc);
				})();
			}, DISK_REFRESH_DEBOUNCE_MS),
		);
	}

	// A note (or a folder holding notes) was renamed. Every per-path record
	// moves with it — above all the write queue: an edit still inside its
	// debounce window would otherwise fire against the old path and be lost.
	// Obsidian may report a folder rename once for the folder and again for
	// each note in it; re-keying is a no-op the second time.
	private onRename(oldPath: string, newPath: string): void {
		const moves: Array<[string, string]> = [];
		const prefix = oldPath + '/';
		const known = new Set<string>([
			...this.states.keys(),
			...this.queue.pendingKeys(),
			...this.diskTimers.keys(),
		]);
		for (const key of known) {
			if (key === oldPath) moves.push([key, newPath]);
			else if (key.startsWith(prefix)) moves.push([key, newPath + key.slice(oldPath.length)]);
		}
		for (const [from, to] of moves) {
			this.queue.rename(from, to);
			const state = this.states.get(from);
			this.states.delete(from);
			if (state) this.states.set(to, state);
			const gen = this.stateGen.get(from);
			this.stateGen.delete(from);
			if (gen !== undefined) this.stateGen.set(to, gen);
			const cache = this.resolveCaches.get(from);
			this.resolveCaches.delete(from);
			if (cache) this.resolveCaches.set(to, cache);
			if (this.initialRendered.delete(from)) this.initialRendered.add(to);
			const timer = this.diskTimers.get(from);
			if (timer !== undefined) {
				window.clearTimeout(timer);
				this.diskTimers.delete(from);
				this.scheduleDiskRefresh(to);
			}
			this.orphans.rename(from, to);
			for (const target of this.orphanNoticeTargets) if (target.path === from) target.path = to;
			this.nav.renamePath(from, to);
		}
		this.notifyChange();
	}

	private forgetPath(path: string): void {
		this.states.delete(path);
		this.stateGen.delete(path);
		this.resolveCaches.delete(path);
		this.initialRendered.delete(path);
		this.orphans.forget(path);
	}

	// The note as `doc` (the editor's current text) reads, resolved — what a
	// command acting on the selection checks against. The cached state is
	// reused when it still describes this text; otherwise (an edit the
	// debounced resolve has not caught up with) it is resolved afresh.
	private readEditorNote(path: string, doc: string): EditorNote {
		const parsed = parseDocument(this.queue.hasPending(path) ? this.queue.preview(path, doc) : doc);
		const state = this.states.get(path);
		if (state && state.body === parsed.matchBody) {
			return {
				body: state.body,
				blockRange: parsed.blockRange,
				annotations: state.annotations,
				outcomes: state.outcomes,
			};
		}
		const outcomes = resolveSelectors(
			parsed.matchBody,
			parsed.annotations.map((a) => ({ id: a.id, selector: a.selector })),
			this.resolveCaches.get(path) ?? null,
		);
		return {
			body: parsed.matchBody,
			blockRange: parsed.blockRange,
			annotations: parsed.annotations,
			outcomes,
		};
	}

	// Queue new annotations and show them straight away at the ranges they
	// were created at, rather than after the next re-resolve.
	private addPlaced(path: string, placed: ReadonlyArray<PlacedAnnotation>): void {
		if (placed.length === 0) return;
		const annotations = placed.map((p) => p.annotation);
		this.queue.request(path, (text) => annotations.reduce((acc, a) => upsertAnnotation(acc, a), text));
		const state = this.states.get(path);
		if (state) {
			for (const { annotation, start, end } of placed) {
				state.annotations.push(annotation);
				state.outcomes.set(annotation.id, {
					status: 'matched',
					start,
					end,
					confidence: 1,
					refreshedSelector: null,
				});
			}
			this.decorateAllFor(path);
			this.rerenderPreviewsForPath(path);
		}
		this.notifyChange();
	}

	// ── Editor attachment (called by the CodeMirror ViewPlugin) ──────────────

	attachEditor(view: EditorView): void {
		this.editors.add(view);
		this.gutters.set(view, new EditorGutter(view, this));
	}

	detachEditor(view: EditorView): void {
		this.editors.delete(view);
		this.gutters.get(view)?.destroy();
		this.gutters.delete(view);
		const timer = this.editorTimers.get(view);
		if (timer !== undefined) {
			window.clearTimeout(timer);
			this.editorTimers.delete(view);
		}
	}

	// The editor reflowed or scrolled — re-place the gutter cards without
	// re-resolving anything.
	onEditorGeometryChange(view: EditorView): void {
		this.gutters.get(view)?.requestLayout();
	}

	scheduleEditorResolve(view: EditorView, delayMs: number): void {
		const existing = this.editorTimers.get(view);
		if (existing !== undefined) window.clearTimeout(existing);
		this.editorTimers.set(
			view,
			window.setTimeout(() => {
				this.editorTimers.delete(view);
				this.resolveEditor(view);
			}, delayMs),
		);
	}

	private resolveEditor(view: EditorView): void {
		// The decisive check for Obsidian's nested table-cell editors. It is
		// repeated here (the ViewPlugin already tries) because this runs from a
		// timer, by which point the view's DOM is certainly attached and the
		// nesting is visible — whereas plugin construction can race that.
		//
		// Resolving from such a view would hand setStateFromDoc a single cell's
		// text as if it were the whole note, wiping every annotation the file
		// has. Undo the attachment rather than merely skipping, so no stale
		// gutter is left mounted inside the cell.
		if (isEmbeddedEditorView(view)) {
			this.detachEditor(view);
			return;
		}
		const path = editorViewPath(view);
		if (path === null) return;
		this.setStateFromDoc(path, view.state.doc.toString());
		this.decorateAllFor(path);
	}

	private hasEditorFor(path: string): boolean {
		for (const view of this.editors) {
			if (editorViewPath(view) === path) return true;
		}
		return false;
	}

	private decorate(view: EditorView): void {
		const path = editorViewPath(view);
		if (path === null) return;
		const state = this.states.get(path);
		if (!state) return;
		applyEditorDecorations(view, state.body, state.annotations, state.outcomes, this.settings, (id) => {
			this.revealAnnotation(path, id);
		});
		// Every cell is stale now: annotations, their positions or the settings
		// that style them may all have changed.
		this.tablePaintGeneration++;
		this.paintTables(view);
		this.gutters.get(view)?.sync(path, state.annotations, state.outcomes, this.settings);
	}

	onEditorRedrawn(view: EditorView): void {
		if (this.paintTables(view)) this.gutters.get(view)?.requestLayout();
	}

	// Paint annotations into the Live Preview table widgets of one editor.
	// Skipped while the cached state describes a different text than the
	// editor holds (an edit not yet re-resolved): its offsets would land in the
	// wrong cells. The decoration pass that follows resolution repaints.
	private paintTables(view: EditorView): boolean {
		if (!view.dom.closest('.markdown-source-view')?.classList.contains('is-live-preview')) return false;
		const path = editorViewPath(view);
		if (path === null) return false;
		const state = this.states.get(path);
		if (!state || !view.contentDOM.querySelector('.cm-table-widget')) return false;
		if (!stateDescribes(state, view.state.doc.toString())) return false;
		return paintLivePreviewTables(
			view.contentDOM,
			(el) => {
				try {
					return view.posAtDOM(el);
				} catch {
					return null;
				}
			},
			this,
			path,
			state,
			this.tablePaintGeneration,
		);
	}

	private decorateAllFor(path: string): void {
		for (const view of this.editors) {
			if (editorViewPath(view) === path) this.decorate(view);
		}
	}

	rerenderPreviews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.getMode() === 'preview') {
				view.previewMode.rerender(true);
			}
		}
	}

	// ── Reading-view gutters ─────────────────────────────────────────────────

	// A section of a note finished rendering — its highlight spans and markers
	// (the things the Reading gutter measures) have just moved.
	onReadingRendered(_path: string): void {
		this.scheduleReadingGutterSync();
	}

	private scheduleReadingGutterSync(): void {
		if (this.readingGutterTimer !== null) window.clearTimeout(this.readingGutterTimer);
		this.readingGutterTimer = window.setTimeout(() => {
			this.readingGutterTimer = null;
			this.syncReadingGutters();
		}, READING_GUTTER_DEBOUNCE_MS);
	}

	// Create a gutter for every markdown leaf now in Reading view, refresh the
	// ones that already exist, and tear down any whose leaf has closed or
	// switched back to editing.
	private syncReadingGutters(): void {
		const live = new Set<HTMLElement>();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.getMode() !== 'preview') continue;
			const path = view.file?.path;
			if (path === undefined) continue;
			const state = this.states.get(path);
			if (!state) {
				// Not parsed yet; ensureFileState notifies when it is.
				void this.ensureFileState(path);
				continue;
			}
			const key = view.contentEl;
			live.add(key);
			let gutter = this.readingGutters.get(key);
			if (!gutter) {
				gutter = new ReadingGutter(key, this);
				this.readingGutters.set(key, gutter);
			}
			gutter.sync(path, state.annotations, state.outcomes, this.settings);
		}
		for (const [key, gutter] of this.readingGutters) {
			if (live.has(key)) continue;
			gutter.destroy();
			this.readingGutters.delete(key);
		}
	}

	// ── Annotation CRUD (used by commands and the sidebar) ───────────────────

	// Selection → annotation (highlight, category picked when several exist);
	// no selection → comment marker at the cursor.
	private annotateOrComment(editor: Editor, ctx: MarkdownView | MarkdownFileInfo): void {
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		if (from === to) {
			this.addAnnotationFromEditor(editor, ctx, 'comment', '');
			return;
		}
		const names = usableCategoryNames(this.settings);
		const first = names[0];
		if (names.length === 0) {
			new Notice('No annotation categories are enabled — check the plugin settings');
			return;
		}
		if (names.length === 1 && first !== undefined) {
			this.addAnnotationFromEditor(editor, ctx, 'highlight', first);
			return;
		}
		new CategorySuggestModal(this.app, names, (name) => {
			this.addAnnotationFromEditor(editor, ctx, 'highlight', name);
		}).open();
	}

	private addAnnotationFromEditor(
		editor: Editor,
		ctx: MarkdownView | MarkdownFileInfo,
		type: AnnotationType,
		categoryName: string,
	): void {
		const path = ctx.file?.path;
		if (path === undefined) return;
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		if (from === to && type !== 'comment') {
			new Notice('Select some text to annotate');
			return;
		}
		const note = this.readEditorNote(path, editor.getValue());
		if (to > note.body.length || touchesBlock(note.blockRange, from, to)) {
			new Notice('The annotation block itself cannot be annotated');
			return;
		}
		// An annotation is never placed inside (or across) another one.
		if (findConflictingAnnotation(note.annotations, note.outcomes, from, to)) {
			new Notice(
				from === to
					? 'A comment cannot be placed inside an existing annotation'
					: 'The selection overlaps an existing annotation — select text outside it',
			);
			return;
		}

		const selector = captureSelector(note.body, from, to);
		if (from === to && selector.prefix === '' && selector.suffix === '') {
			new Notice('Cannot anchor a comment in an empty note');
			return;
		}
		const nowMs = Date.now();
		const [id] = generateUniqueIds(
			1,
			nowMs,
			Math.random,
			new Set(note.annotations.map((a) => a.id)),
		);
		if (id === undefined) return;
		const annotation = createAnnotation({
			id,
			type,
			category: categoryName,
			selector,
			comment: '',
			author: this.settings.author,
			nowMs,
		});
		this.addPlaced(path, [{ annotation, start: from, end: to }]);
		if (type === 'comment') void this.activateSidebar();
	}

	setComment(path: string, id: string, comment: string): void {
		this.patchAnnotation(path, id, { comment, dateModified: formatTimestamp(Date.now()) });
	}

	setStatus(path: string, id: string, status: 'open' | 'closed'): void {
		const now = formatTimestamp(Date.now());
		this.patchAnnotation(path, id, {
			status,
			dateClosed: status === 'closed' ? now : null,
			dateModified: now,
		});
	}

	// Reassign one annotation to a different category (sidebar dropdown).
	setCategory(path: string, id: string, categoryName: string): void {
		this.patchAnnotation(path, id, {
			category: categoryName,
			dateModified: formatTimestamp(Date.now()),
		});
		this.decorateAllFor(path);
		this.rerenderPreviews();
	}

	// Rename a category in settings AND rewrite the "category" field in every
	// annotated note that references the old name (they store the name).
	async renameCategory(oldName: string, newName: string): Promise<boolean> {
		const styles = this.settings.categoryStyles;
		const current = styles[oldName];
		if (!current) return false;
		if (newName === '' || isUnsafeKey(newName) || styles[newName]) return false;

		// Move the key while preserving the display order.
		const next: Record<string, typeof current> = {};
		for (const [key, value] of Object.entries(styles)) {
			next[key === oldName ? newName : key] = value;
		}
		this.settings.categoryStyles = next;
		await this.saveSettings();

		let fileCount = 0;
		for (const file of this.app.vault.getMarkdownFiles()) {
			const doc = await this.app.vault.cachedRead(file);
			if (!doc.includes(BLOCK_OPEN)) continue;
			const { annotations } = parseDocument(doc);
			if (!annotations.some((a) => a.category === oldName)) continue;
			this.queue.request(file.path, (text) => renameAnnotationCategory(text, oldName, newName));
			fileCount++;
			const state = this.states.get(file.path);
			if (state) {
				for (const a of state.annotations) {
					if (a.category === oldName) a.category = newName;
				}
			}
		}
		if (fileCount > 0) {
			new Notice(
				`MD Annotation: renamed category in ${fileCount} note${fileCount === 1 ? '' : 's'}`,
			);
			this.notifyChange();
		}
		return true;
	}

	// Re-resolve every orphaned annotation at the relaxed repair bar, and adopt
	// each one that lands somewhere unambiguous. Mutates `annotations` and
	// `outcomes` in place and queues the new selectors; returns how many were
	// re-anchored. Ambiguous orphans are left alone — two plausible sites are
	// never guessed between, at any confidence bar.
	private repairOrphans(
		body: string,
		annotations: ReadonlyArray<Annotation>,
		outcomes: Map<string, MatchResult>,
		path: string,
	): number {
		let repaired = 0;
		for (const annotation of annotations) {
				if (!isOrphaned(outcomes.get(annotation.id))) continue;
			const result = repairSelector(body, annotation.selector);
			if (result.status !== 'matched') continue;
			// Re-capture from where it actually landed, so the annotation is
			// anchored to today's text rather than to the drifted original.
			const selector = captureSelector(body, result.start, result.end);
			const dateModified = formatTimestamp(Date.now());
			annotation.selector = selector;
			annotation.dateModified = dateModified;
			outcomes.set(annotation.id, { ...result, refreshedSelector: null });
			this.queue.request(path, (text) =>
				updateAnnotation(text, annotation.id, { selector, dateModified }),
			);
			repaired++;
		}
		return repaired;
	}

	// ── Orphan prompting ─────────────────────────────────────────────────────

	// Ids that are still orphaned annotations of `path` right now. Both the
	// prompt and its Delete button re-check through this: the note may have
	// changed (an undo re-matched the text) since the ids were collected.
	private stillOrphaned(path: string, ids: ReadonlyArray<string>): string[] {
		const state = this.states.get(path);
		if (!state) return [];
		const current = new Set(orphanIds(state.annotations, state.outcomes));
		return ids.filter((id) => current.has(id));
	}

	// One Notice per settled batch, naming a single orphan by its text or
	// counting several. Its Delete button removes exactly the ids in the batch
	// that are STILL orphaned when it is clicked; letting the Notice expire
	// keeps them, still listed in the sidebar.
	private promptForOrphans(path: string, pending: ReadonlyArray<string>): void {
		const ids = this.stillOrphaned(path, pending);
		if (ids.length === 0) return;
		const state = this.states.get(path);
		const first = state?.annotations.find((a) => a.id === ids[0]);
		const quote = first?.selector.exact ?? '';
		const label =
			ids.length > 1
				? `${ids.length} annotations no longer match any text in this note`
				: quote === ''
					? 'A comment marker no longer matches anywhere in this note'
					: `Annotation "${excerpt(quote, EXCERPT_LENGTH)}" no longer matches any text in this note`;

		// Up to ORPHAN_NOTICE_MS can pass before the click; a rename in the
		// meantime moves this holder's path along (see onRename).
		const target = { path };
		this.orphanNoticeTargets.add(target);
		window.setTimeout(() => this.orphanNoticeTargets.delete(target), ORPHAN_NOTICE_MS);

		const frag = activeDocument.createDocumentFragment();
		frag.createDiv({ text: `MD Annotation: ${label}`, cls: 'mdann-notice-text' });
		const row = frag.createDiv({ cls: 'mdann-notice-buttons' });
		const del = row.createEl('button', {
			text: ids.length > 1 ? `Delete ${ids.length}` : 'Delete',
			cls: 'mod-warning',
		});
		del.addEventListener('click', () => {
			this.orphanNoticeTargets.delete(target);
			const live = this.stillOrphaned(target.path, ids);
			if (live.length === 0) {
				new Notice('MD Annotation: nothing to delete — those annotations match again');
				return;
			}
			this.deleteAnnotations(target.path, live);
			new Notice(
				`MD Annotation: deleted ${live.length} orphaned annotation${live.length === 1 ? '' : 's'}`,
			);
		});
		const keep = row.createEl('button', { text: 'Keep' });
		keep.setAttribute('aria-label', 'Leave it in the sidebar to re-anchor later');
		new Notice(frag, ORPHAN_NOTICE_MS);
		// Both buttons let the click bubble to the Notice, which dismisses it;
		// "Keep" therefore needs no handler beyond existing to be pressed.
		void keep;
	}

	// ── Bulk deletion ────────────────────────────────────────────────────────

	// One queued rewrite for the whole batch rather than one per id, so a
	// cleanup of twenty orphans is a single edit to the note.
	deleteAnnotations(path: string, ids: ReadonlyArray<string>): number {
		if (ids.length === 0) return 0;
		const drop = new Set(ids);
		this.queue.request(path, (text) => removeAnnotations(text, ids));
		const state = this.states.get(path);
		let removed = ids.length;
		if (state) {
			const before = state.annotations.length;
			state.annotations = state.annotations.filter((a) => !drop.has(a.id));
			removed = before - state.annotations.length;
			for (const id of drop) state.outcomes.delete(id);
			this.decorateAllFor(path);
			this.rerenderPreviewsForPath(path);
			this.notifyChange();
		}
		this.orphans.drop(path, drop);
		return removed;
	}

	// How many orphans the note currently holds, for the sidebar's delete
	// confirmation (which counts the whole note, not just the filtered list).
	orphanCount(path: string): number {
		const state = this.states.get(path);
		if (!state) return 0;
		return orphanIds(state.annotations, state.outcomes).length;
	}

	// Sidebar "Delete all orphans" button.
	deleteOrphansInNote(path: string): number {
		const state = this.states.get(path);
		if (!state) return 0;
		return this.deleteAnnotations(path, orphanIds(state.annotations, state.outcomes));
	}

	// Sidebar "Fix orphans" button: the same pass, on the note already parsed.
	repairOrphansInNote(path: string): number {
		const state = this.states.get(path);
		if (!state) return 0;
		const repaired = this.repairOrphans(state.body, state.annotations, state.outcomes, path);
		if (repaired > 0) {
			this.decorateAllFor(path);
			this.rerenderPreviewsForPath(path);
			this.notifyChange();
		}
		return repaired;
	}

	reanchorFromSelection(path: string, id: string): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view || view.file?.path !== path) {
			new Notice('Open the note in an editor and select the new text first');
			return;
		}
		const editor = view.editor;
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		if (from === to) {
			new Notice('Select the text to re-anchor this annotation to');
			return;
		}
		const note = this.readEditorNote(path, editor.getValue());
		if (to > note.body.length || touchesBlock(note.blockRange, from, to)) {
			new Notice('The annotation block itself cannot be annotated');
			return;
		}
		// Same rule as a new annotation, ignoring where this one sits now.
		if (findConflictingAnnotation(note.annotations, note.outcomes, from, to, id)) {
			new Notice('The selection overlaps an existing annotation — select text outside it');
			return;
		}
		const selector = captureSelector(note.body, from, to);
		this.patchAnnotation(path, id, { selector, dateModified: formatTimestamp(Date.now()) });
		const state = this.states.get(path);
		if (state) {
			state.outcomes.set(id, {
				status: 'matched',
				start: from,
				end: to,
				confidence: 1,
				refreshedSelector: null,
			});
			this.decorateAllFor(path);
			this.rerenderPreviewsForPath(path);
			this.notifyChange();
		}
	}

	private patchAnnotation(
		path: string,
		id: string,
		patch: Partial<Omit<Annotation, 'id'>> & { selector?: TextQuoteSelector },
	): void {
		this.queue.request(path, (text) => updateAnnotation(text, id, patch));
		const state = this.states.get(path);
		if (state) {
			const idx = state.annotations.findIndex((a) => a.id === id);
			const current = state.annotations[idx];
			if (current) state.annotations[idx] = { ...current, ...patch, id };
			this.notifyChange();
		}
	}

	deleteAnnotation(path: string, id: string): void {
		this.queue.request(path, (text) => removeAnnotation(text, id));
		const state = this.states.get(path);
		if (state) {
			state.annotations = state.annotations.filter((a) => a.id !== id);
			state.outcomes.delete(id);
			this.decorateAllFor(path);
			this.rerenderPreviewsForPath(path);
			this.notifyChange();
		}
	}

	deleteUnparseableLine(path: string, raw: string): void {
		this.queue.request(path, (text) => removeUnparseableLine(text, raw));
		const state = this.states.get(path);
		if (state) {
			const idx = state.unparseable.indexOf(raw);
			if (idx !== -1) state.unparseable.splice(idx, 1);
			this.notifyChange();
		}
	}

	// ── Navigation & sidebar (see navigation.ts) ─────────────────────────────

	jumpToAnnotation(path: string, id: string): Promise<void> {
		return this.nav.jumpToAnnotation(path, id);
	}

	revealAnnotation(path: string, id: string): void {
		this.nav.revealAnnotation(path, id);
	}

	revealFromGutter(path: string, id: string): void {
		this.nav.revealFromGutter(path, id);
	}

	onEditorSelectionChange(view: EditorView): void {
		this.nav.onEditorSelectionChange(view);
	}

	nearestToCursor(path: string): string | null {
		return this.nav.nearestToCursor(path);
	}

	consumePendingReveal(path: string): PendingReveal | null {
		return this.nav.consumePendingReveal(path);
	}

	flashAnnotationInText(id: string): void {
		this.nav.flashAnnotationInText(id);
	}

	activateSidebar(): Promise<void> {
		return this.nav.activateSidebar();
	}

	toggleSidebar(): Promise<void> {
		return this.nav.toggleSidebar();
	}

	private hasSidebar(): boolean {
		return this.nav.hasSidebar();
	}

	activeMarkdownFile(): TFile | null {
		const file = this.app.workspace.getActiveFile();
		return file && file.extension === 'md' ? file : null;
	}

	// ── Change notification (sidebar refresh) ────────────────────────────────

	onStateChange(listener: () => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	notifyChange(): void {
		for (const listener of this.changeListeners) listener();
		// Reading view has no equivalent of the editor's decoration pass, so its
		// gutters are refreshed from the same signal the sidebar listens to.
		this.scheduleReadingGutterSync();
	}
}
