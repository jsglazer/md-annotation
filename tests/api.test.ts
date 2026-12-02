import { describe, expect, it } from 'vitest';
import type { ApiFile, ApiVault } from '../src/api';
import { createApi } from '../src/api';
import { upsertAnnotation } from '../src/core/block';
import type { Annotation } from '../src/core/types';

function ann(id: string): Annotation {
	return {
		id,
		type: 'highlight',
		category: 'c',
		selector: { exact: 'q', prefix: '', suffix: '' },
		comment: '',
		author: '',
		status: 'open',
		dateCreate: '',
		dateModified: '',
		dateClosed: null,
	};
}

class FakeVault implements ApiVault {
	files = new Map<string, { file: ApiFile; text: string }>();
	reads: string[] = [];
	put(path: string, text: string, mtime: number): void {
		this.files.set(path, { file: { path, extension: 'md', stat: { mtime } }, text });
	}
	getFileByPath(path: string): ApiFile | null {
		return this.files.get(path)?.file ?? null;
	}
	getMarkdownFiles(): ApiFile[] {
		return [...this.files.values()].map((f) => f.file);
	}
	cachedRead(file: ApiFile): Promise<string> {
		this.reads.push(file.path);
		return Promise.resolve(this.files.get(file.path)?.text ?? '');
	}
}

describe('public API (shell, with a fake vault)', () => {
	it('caches parsed notes by mtime (audit Low: getAllAnnotations re-read the vault)', async () => {
		const vault = new FakeVault();
		vault.put('a.md', upsertAnnotation('A\n', ann('a1')), 1);
		vault.put('b.md', 'no annotations', 1);
		const api = createApi(vault, () => []);
		await api.getAllAnnotations();
		await api.getAllAnnotations();
		expect(vault.reads).toEqual(['a.md', 'b.md']);
		vault.put('a.md', upsertAnnotation(upsertAnnotation('A\n', ann('a1')), ann('a2')), 2);
		const all = await api.getAllAnnotations();
		expect(vault.reads).toEqual(['a.md', 'b.md', 'a.md']);
		expect(all[0]?.annotations.map((a) => a.id)).toEqual(['a1', 'a2']);
	});

	it('answers from live plugin state for notes it has open (audit Low)', async () => {
		const vault = new FakeVault();
		vault.put('a.md', upsertAnnotation('A\n', ann('disk')), 1);
		const api = createApi(vault, () => [], (path) => (path === 'a.md' ? [ann('live')] : null));
		const anns = await api.getAnnotations('a.md');
		expect(anns.map((a) => a.id)).toEqual(['live']);
		expect(vault.reads).toEqual([]);
	});

	it('returns deep copies carrying the legacy format alias', async () => {
		const vault = new FakeVault();
		const live = [ann('x')];
		const api = createApi(vault, () => [], () => live);
		vault.put('a.md', '', 1);
		const [copy] = await api.getAnnotations('a.md');
		expect(copy?.format).toBe('c');
		if (copy) copy.selector.exact = 'mutated';
		expect(live[0]?.selector.exact).toBe('q');
	});
});
