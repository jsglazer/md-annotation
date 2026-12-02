import { describe, expect, it } from 'vitest';
import { Transaction } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import { applyThroughEditors } from '../src/editor/applyEdit';

// Stand-in for an EditorView: enough to read the doc and record dispatches.
class FakeView {
	dispatched: TransactionSpec[] = [];
	constructor(
		public path: string | null,
		private text: string,
	) {}
	get state() {
		return { doc: { toString: () => this.text } };
	}
	dispatch(spec: TransactionSpec): void {
		this.dispatched.push(spec);
		const c = spec.changes as { from: number; to: number; insert: string };
		this.text = this.text.slice(0, c.from) + c.insert + this.text.slice(c.to);
	}
	get doc(): string {
		return this.text;
	}
}

describe('applyThroughEditors (shell, with a fake EditorView)', () => {
	it('returns false when no editor shows the path', () => {
		const views = [new FakeView('other.md', 'x')];
		expect(applyThroughEditors(views, (v) => v.path, 'n.md', (t) => t + '!')).toBe(false);
		expect(views[0]?.dispatched).toEqual([]);
	});

	it('dispatches only the changed stretch, outside undo history', () => {
		const before = 'Body text.\n\n%%md-annotation\n{"a":1}\n%%\n';
		const at = before.indexOf('1}');
		const view = new FakeView('n.md', before);
		const ok = applyThroughEditors([view], (v) => v.path, 'n.md', (t) => t.replace('{"a":1}', '{"a":2}'));
		expect(ok).toBe(true);
		expect(view.dispatched).toHaveLength(1);
		const spec = view.dispatched[0];
		expect(spec?.changes).toEqual({ from: at, to: at + 1, insert: '2' });
		const ann = spec?.annotations as { type: unknown; value: unknown };
		expect(ann.type).toBe(Transaction.addToHistory);
		expect(ann.value).toBe(false);
		expect(view.doc).toContain('{"a":2}');
	});

	it('claims the write without dispatching when nothing changes', () => {
		const view = new FakeView('n.md', 'same');
		expect(applyThroughEditors([view], (v) => v.path, 'n.md', (t) => t)).toBe(true);
		expect(view.dispatched).toEqual([]);
	});

	it('uses the first matching editor only', () => {
		const a = new FakeView('n.md', 'x');
		const b = new FakeView('n.md', 'x');
		applyThroughEditors([a, b], (v) => v.path, 'n.md', (t) => t + 'y');
		expect(a.dispatched).toHaveLength(1);
		expect(b.dispatched).toHaveLength(0);
	});
});
