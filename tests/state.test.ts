import { describe, expect, it } from 'vitest';
import { BLOCK_CLOSE, BLOCK_OPEN, parseDocument, serializeAnnotationLine } from '../src/core/block';
import type { FileAnnotationState } from '../src/state';
import { stateDescribes } from '../src/state';

function stateFor(doc: string): FileAnnotationState {
	const p = parseDocument(doc);
	return { body: p.matchBody, blockRange: p.blockRange, annotations: p.annotations, unparseable: [], outcomes: new Map() };
}

const line = serializeAnnotationLine({
	id: 'a',
	type: 'highlight',
	category: '',
	selector: { exact: 'x', prefix: '', suffix: '' },
	comment: '',
	author: '',
	status: 'open',
	dateCreate: '',
	dateModified: '',
	dateClosed: null,
});

describe('stateDescribes — is the cached state still this text?', () => {
	it('normal note: the body is a prefix of the document', () => {
		const doc = `Text\n\n${BLOCK_OPEN}\n${line}\n${BLOCK_CLOSE}\n`;
		const state = stateFor(doc);
		expect(stateDescribes(state, doc)).toBe(true);
		expect(stateDescribes(state, doc.replace('Text', 'Texx'))).toBe(false);
	});

	it('tail text below the block: compares around the blanked block', () => {
		const doc = `Text\n${BLOCK_OPEN}\n${line}\n${BLOCK_CLOSE}\nTail\n`;
		const state = stateFor(doc);
		expect(stateDescribes(state, doc)).toBe(true);
		expect(stateDescribes(state, doc.replace('Tail', 'Tall'))).toBe(false);
	});
});
