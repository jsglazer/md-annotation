import { defineConfig } from 'vitest/config';

// Headless tests. src/core/ has zero dependencies on 'obsidian' or the DOM;
// the shell modules under test (api.ts, editor/applyEdit.ts) take narrow
// interfaces, so a fake vault / stand-in EditorView is enough — no stubs of
// the 'obsidian' package are needed.
export default defineConfig({
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node',
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			reporter: ['text', 'html'],
		},
	},
});
