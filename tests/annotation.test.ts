import { describe, expect, it } from 'vitest';
import { generateAnnotationId, generateUniqueIds } from '../src/core/annotation';

describe('generateAnnotationId — wider entropy (audit Low)', () => {
	it('is the base36 time, a dash, and 8 base36 random chars', () => {
		expect(generateAnnotationId(0, 0)).toBe('0-00000000');
		expect(generateAnnotationId(1_700_000_000_000, 0.5)).toMatch(/^[0-9a-z]+-[0-9a-z]{8}$/);
	});
	it('clamps out-of-range randomness instead of overflowing the width', () => {
		expect(generateAnnotationId(0, 1)).toMatch(/^0-[0-9a-z]{8}$/);
		expect(generateAnnotationId(0, -1)).toBe('0-00000000');
	});
	it('distinguishes randomness a 4-char id could not', () => {
		// These two collide in the old 36^4 space.
		expect(generateAnnotationId(5, 0.1)).not.toBe(generateAnnotationId(5, 0.1 + 1e-7));
	});
});

describe('generateUniqueIds — no collision inside a paste batch', () => {
	it('re-draws a repeated random value', () => {
		const draws = [0.25, 0.25, 0.25, 0.75];
		let i = 0;
		const ids = generateUniqueIds(2, 1000, () => draws[i++] ?? 0.5);
		expect(new Set(ids).size).toBe(2);
		expect(i).toBe(4);
	});
	it('avoids ids already taken in the note', () => {
		const taken = new Set([generateAnnotationId(1000, 0.25)]);
		const draws = [0.25, 0.6];
		let i = 0;
		const ids = generateUniqueIds(1, 1000, () => draws[i++] ?? 0.9, taken);
		expect(ids).toEqual([generateAnnotationId(1000, 0.6)]);
	});
	it('mints as many as asked', () => {
		expect(generateUniqueIds(50, 1000, Math.random)).toHaveLength(50);
	});
});
