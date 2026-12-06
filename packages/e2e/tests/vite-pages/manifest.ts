import { defineNamespace, definePages } from "@nodecg/core";

import { pages } from "./src/pages.gen.ts";

export const pagesManifest = defineNamespace("e2e-vite-pages", {
	page: definePages(pages),
});

export const parentManifest = defineNamespace("e2e-vite-pages-parent", {
	children: { pages: pagesManifest },
});
