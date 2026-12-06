import { tickerManifest } from "@nodecg-private/example-plugin-ticker";
import { timeManifest } from "@nodecg-private/example-plugin-time";
import { pagesManifest } from "@nodecg-private/example-vite-pages";
import { defineNamespace, definePages } from "@nodecg/core";
import { Schema } from "effect";

import { pages } from "../pages.gen.ts";

export const showManifest = defineNamespace("show", {
	replicant: {
		title: {
			schema: Schema.String,
			permission: { read: { everyone: "allow" } },
		},
	},
	computed: {
		visibleMessages: {
			schema: Schema.Array(Schema.String),
			permission: { read: { everyone: "allow" } },
		},
	},
	page: definePages(pages),
	children: {
		pages: pagesManifest,
		ticker: tickerManifest,
		time: timeManifest,
	},
});
