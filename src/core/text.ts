// Small pure text helpers shared by the shell and the editor layer.

// One-line excerpt of `text` at most `max` characters (plus an ellipsis),
// cut on a word boundary when there is one in the back half of the cut.
// Whitespace runs collapse to single spaces; empty input gives ''.
export function excerpt(text: string, max: number): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max);
	const space = cut.lastIndexOf(' ');
	return (space > max / 2 ? cut.slice(0, space) : cut) + '…';
}

// The smallest single replacement that turns `current` into `next`: the
// common prefix and suffix are left alone. Null when the two are equal.
// Every queued block edit rewrites only the end of the note, so applying just
// this stretch through an editor leaves the caret and selection above it
// exactly where they were.
export function minimalChange(
	current: string,
	next: string,
): { from: number; to: number; insert: string } | null {
	if (current === next) return null;
	let start = 0;
	const shortest = Math.min(current.length, next.length);
	while (start < shortest && current[start] === next[start]) start++;
	let endCurrent = current.length;
	let endNext = next.length;
	while (endCurrent > start && endNext > start && current[endCurrent - 1] === next[endNext - 1]) {
		endCurrent--;
		endNext--;
	}
	return { from: start, to: endCurrent, insert: next.slice(start, endNext) };
}
