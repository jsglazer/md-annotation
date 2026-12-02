// Annotation construction helpers. Pure: time and randomness are inputs, so
// results are deterministic and testable.

import type { Annotation, AnnotationType, TextQuoteSelector } from './types';

// Characters of injected entropy per id. Eight base36 characters is ~41 bits
// (36^8 ≈ 2.8e12), comfortably inside one Math.random() double's 53, and
// makes a same-millisecond collision negligible even for a large paste.
const ID_RANDOM_CHARS = 8;

// Compact unique id: base36 timestamp + ID_RANDOM_CHARS base36 chars of
// injected entropy.
export function generateAnnotationId(nowMs: number, random: number): string {
	const t = Math.max(0, Math.floor(nowMs)).toString(36);
	const span = 36 ** ID_RANDOM_CHARS;
	const clamped = Math.min(Math.max(random, 0), 1 - 1 / span);
	const r = Math.floor(clamped * span)
		.toString(36)
		.padStart(ID_RANDOM_CHARS, '0');
	return `${t}-${r}`;
}

// `count` ids minted for one batch (e.g. a paste carrying several
// annotations, all stamped with the same millisecond), none repeating each
// other or any id in `taken`. A clash is re-drawn rather than trusted to be
// impossible: two equal ids would make the second upsert silently replace
// the first annotation.
export function generateUniqueIds(
	count: number,
	nowMs: number,
	random: () => number,
	taken: ReadonlySet<string> = new Set(),
): string[] {
	const seen = new Set(taken);
	const out: string[] = [];
	while (out.length < count) {
		const id = generateAnnotationId(nowMs, random());
		if (seen.has(id)) continue;
		seen.add(id);
		out.push(id);
	}
	return out;
}

// ISO 8601 UTC timestamp for the metadata date fields.
export function formatTimestamp(nowMs: number): string {
	return new Date(nowMs).toISOString();
}

export interface CreateAnnotationInput {
	id: string;
	type: AnnotationType;
	category: string;
	selector: TextQuoteSelector;
	comment: string;
	author: string;
	nowMs: number;
}

export function createAnnotation(input: CreateAnnotationInput): Annotation {
	const created = formatTimestamp(input.nowMs);
	return {
		id: input.id,
		type: input.type,
		category: input.category,
		selector: input.selector,
		comment: input.comment,
		author: input.author,
		status: 'open',
		dateCreate: created,
		dateModified: created,
		dateClosed: null,
	};
}
