import { defineNamespace, definePages } from "@nodecg/core";

import { pages } from "./pages.gen.ts";

export const pagesManifest = defineNamespace("pages", {
	page: definePages(pages),
});
