import { describe, expect, it } from 'vitest';
import {
	BLOCK_CLOSE,
	BLOCK_OPEN,
	findBlockRange,
	parseDocument,
	serializeAnnotationLine,
	touchesBlock,
	upsertAnnotation,
} from '../src/core/block';
import type { Annotation } from '../src/core/types';

function makeAnnotation(id: string, overrides: Partial<Annotation> = {}): Annotation {
	return {
		id,
		type: 'highlight',
		category: 'default',
		selector: { exact: 'quote', prefix: 'pre ', suffix: ' post' },
		comment: '',
		author: 'josh',
		status: 'open',
		dateCreate: '2026-07-22T00:00:00.000Z',
		dateModified: '2026-07-22T00:00:00.000Z',
		dateClosed: null,
		...overrides,
	};
}

describe('serializeAnnotationLine — %% can never close the block early (audit Medium)', () => {
	const tricky = makeAnnotation('p1', {
		comment: 'see %%inline note%% here',
		selector: { exact: 'a %% b', prefix: 'before %%x%% ', suffix: ' 100% done' },
		extras: { note: '50%' },
	});

	it('emits no literal % at all', () => {
		expect(serializeAnnotationLine(tricky)).not.toContain('%');
	});

	it('round-trips %% in comment, quote, prefix, suffix and extras', () => {
		const doc = upsertAnnotation('Body text.\n', tricky);
		// The only %% lines in the file are the block's own markers.
		expect(doc.split('\n').filter((l) => l.includes('%%'))).toEqual([BLOCK_OPEN, BLOCK_CLOSE]);
		const back = parseDocument(doc).annotations[0];
		expect(back?.comment).toBe(tricky.comment);
		expect(back?.selector).toEqual(tricky.selector);
		expect(back?.extras?.note).toBe('50%');
	});

	it('still reads lines written before the fix (raw % inside JSON)', () => {
		const legacy = JSON.stringify({ ...makeAnnotation('old'), comment: '10% off' });
		const doc = `Body\n\n${BLOCK_OPEN}\n${legacy}\n${BLOCK_CLOSE}\n`;
		expect(parseDocument(doc).annotations[0]?.comment).toBe('10% off');
	});
});

describe('block detection ignores markers inside fenced code (audit Low)', () => {
	const example = [
		'How the format looks:',
		'',
		'```',
		BLOCK_OPEN,
		serializeAnnotationLine(makeAnnotation('example')),
		BLOCK_CLOSE,
		'```',
		'',
		'More text.',
	].join('\n');

	it('a note with only a fenced example has no block', () => {
		const parsed = parseDocument(example);
		expect(parsed.annotations).toEqual([]);
		expect(parsed.body).toBe(example);
		expect(parsed.blockRange).toBeNull();
		expect(findBlockRange(example)).toBeNull();
	});

	it('a write leaves the fenced example where it is', () => {
		const doc = upsertAnnotation(example, makeAnnotation('real'));
		expect(doc.startsWith(example)).toBe(true);
		expect(parseDocument(doc).annotations.map((a) => a.id)).toEqual(['real']);
	});

	it('finds the real block below a fenced example', () => {
		const doc = upsertAnnotation(example, makeAnnotation('real'));
		expect(parseDocument(doc).annotations.map((a) => a.id)).toEqual(['real']);
	});

	it('~~~ fences count too', () => {
		const tilde = example.replace(/```/g, '~~~');
		expect(parseDocument(tilde).annotations).toEqual([]);
	});

	it('an unclosed fence does not hide the real block', () => {
		const doc = upsertAnnotation('Text\n```\nnever closed\n', makeAnnotation('real'));
		expect(parseDocument(doc).annotations.map((a) => a.id)).toEqual(['real']);
	});
});

describe('text below the block: offsets stay document offsets (audit Low)', () => {
	const line = serializeAnnotationLine(makeAnnotation('a'));
	const above = 'Top line.\n';
	const block = `${BLOCK_OPEN}\n${line}\n${BLOCK_CLOSE}`;
	const doc = `${above}${block}\nTyped below the block.\n`;

	it('matchBody has the document length and blanks only the block', () => {
		const parsed = parseDocument(doc);
		expect(parsed.matchBody.length).toBe(doc.length);
		const tailAt = doc.indexOf('Typed below');
		expect(parsed.matchBody.indexOf('Typed below')).toBe(tailAt);
		expect(parsed.matchBody).not.toContain(BLOCK_OPEN);
		expect(parsed.matchBody.split('\n').length).toBe(doc.split('\n').length);
	});

	it('body still relocates the tail above the block on the next write', () => {
		const parsed = parseDocument(doc);
		expect(parsed.body).toBe('Top line.\nTyped below the block.\n');
		const rewritten = upsertAnnotation(doc, makeAnnotation('b'));
		expect(rewritten.indexOf('Typed below')).toBeLessThan(rewritten.indexOf(BLOCK_OPEN));
	});

	it('matchBody equals body when the block ends the note', () => {
		const normal = `${above}\n${block}\n`;
		const parsed = parseDocument(normal);
		expect(parsed.matchBody).toBe(parsed.body);
	});

	it('blockRange matches findBlockRange and covers the markers', () => {
		const parsed = parseDocument(doc);
		expect(parsed.blockRange).toEqual(findBlockRange(doc));
		const r = parsed.blockRange;
		expect(r && doc.slice(r.start, r.end)).toBe(block);
	});
});

describe('touchesBlock', () => {
	const range = { start: 10, end: 30 };
	it('refuses selections that reach into the block', () => {
		expect(touchesBlock(range, 5, 12)).toBe(true);
		expect(touchesBlock(range, 12, 40)).toBe(true);
	});
	it('refuses a caret inside the block, allows one just before it', () => {
		expect(touchesBlock(range, 20, 20)).toBe(true);
		expect(touchesBlock(range, 10, 10)).toBe(false);
	});
	it('allows text on either side and documents without a block', () => {
		expect(touchesBlock(range, 0, 10)).toBe(false);
		expect(touchesBlock(range, 31, 40)).toBe(false);
		expect(touchesBlock(null, 0, 100)).toBe(false);
	});
});
