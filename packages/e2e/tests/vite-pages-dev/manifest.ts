import { defineNamespace, definePages } from "@nodecg/core";

import { pages } from "./src/pages.gen.ts";

export const pagesDevManifest = defineNamespace("e2e-vite-pages-dev", {
	page: definePages(pages),
});
