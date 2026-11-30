import { describe, test } from "vitest";

import { definePages } from "./define-pages.ts";

describe("definePages", () => {
	test("refuses a page name that isn't file-safe", () => {
		// @ts-expect-error a/b is not a file-safe name
		definePages({ dashboard: { "a/b": {} } });
	});

	test("refuses page names that differ only in case", () => {
		// @ts-expect-error Panel and panel clash
		definePages({ dashboard: { Panel: {}, panel: {} } });
	});

	test("refuses an unknown page group", () => {
		// @ts-expect-error graphic is not a page group
		definePages({ dashboard: { panel: {} }, graphic: { overlay: {} } });
	});
});
