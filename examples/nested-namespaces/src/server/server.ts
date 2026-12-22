import { tickerNamespace } from "@nodecg-private/example-plugin-ticker/server";
import { implementTime } from "@nodecg-private/example-plugin-time/server";
import { pagesNamespace } from "@nodecg-private/example-vite-pages/server";
import { implementNamespace, loadNamespace } from "@nodecg/server";

import { showManifest } from "../shared/manifest.ts";

const showNamespace = implementNamespace(showManifest, {
	seedReplicant: { title: () => "Nested namespaces" },
	children: {
		pages: pagesNamespace,
		ticker: tickerNamespace,
		time: implementTime(),
	},
	implementComputed: {
		visibleMessages: (ctx) => {
			const now = ctx.children.time.replicant.time.get();
			return ctx.children.ticker.replicant.messages
				.get()
				.filter(({ postedAt }) => now - postedAt < 10_000)
				.map(({ text }) => text);
		},
	},
	frontend: {
		dir: [import.meta.resolve("../../dist")],
		vite: import.meta.resolve("../.."),
	},
});

const loaded = await loadNamespace(showNamespace);

loaded.start();
