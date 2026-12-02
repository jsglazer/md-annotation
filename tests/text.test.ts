import { describe, expect, it } from 'vitest';
import { excerpt, minimalChange } from '../src/core/text';

describe('excerpt — the one shared helper', () => {
	it('flattens whitespace and leaves short text alone', () => {
		expect(excerpt('  a\n\tb  ', 10)).toBe('a b');
		expect(excerpt('', 10)).toBe('');
	});
	it('cuts on a word boundary in the back half', () => {
		expect(excerpt('alpha beta gamma delta', 14)).toBe('alpha beta…');
	});
	it('hard-cuts when no boundary is close enough', () => {
		expect(excerpt('abcdefghijklmnop', 6)).toBe('abcdef…');
	});
});

describe('minimalChange', () => {
	it('is null for identical text', () => {
		expect(minimalChange('same', 'same')).toBeNull();
	});
	it('replaces only the changed tail', () => {
		expect(minimalChange('body\nOLD\n', 'body\nNEW BLOCK\n')).toEqual({
			from: 5,
			to: 8,
			insert: 'NEW BLOCK',
		});
	});
	it('handles pure insertion and deletion', () => {
		expect(minimalChange('ab', 'abc')).toEqual({ from: 2, to: 2, insert: 'c' });
		expect(minimalChange('abc', 'ab')).toEqual({ from: 2, to: 3, insert: '' });
	});
	it('applying the change reproduces the target', () => {
		const cur = 'x'.repeat(50) + 'middle' + 'y'.repeat(50);
		const next = 'x'.repeat(50) + 'MID' + 'y'.repeat(50);
		const c = minimalChange(cur, next);
		expect(c && cur.slice(0, c.from) + c.insert + cur.slice(c.to)).toBe(next);
	});
});
