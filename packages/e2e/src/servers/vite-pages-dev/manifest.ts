import { defineNamespace, definePages } from "@nodecg/core";

import { pages as childPages } from "./src/browser/child/src/pages.gen.ts";
import { pages } from "./src/pages.gen.ts";

export const childManifest = defineNamespace("e2e-vite-pages-dev-child", {
	page: definePages(childPages),
});

export const pagesDevManifest = defineNamespace("e2e-vite-pages-dev", {
	page: definePages(pages),
	children: { child: childManifest },
});
