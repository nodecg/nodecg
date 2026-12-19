import { defineNamespace, definePages } from "@nodecg/core";
import { Schema } from "effect";

import { pages } from "./src/pages.gen.ts";

export const pagesManifest = defineNamespace("e2e-vite-pages", {
	page: definePages(pages),
	replicant: {
		value: {
			schema: Schema.String,
			permission: { read: { everyone: "allow" } },
		},
	},
});

export const vitePagesManifest = defineNamespace("e2e-vite-pages-parent", {
	page: definePages(pages),
	replicant: {
		value: {
			schema: Schema.String,
			permission: { read: { everyone: "allow" } },
		},
	},
	children: { pages: pagesManifest },
});
