import { implementNamespace } from "@nodecg/server";

import { pagesManifest } from "../manifest.ts";

export const pagesNamespace = implementNamespace(pagesManifest, {
	frontend: {
		dir: [import.meta.resolve("../../dist")],
		vite: import.meta.resolve("../../vite.config.ts"),
	},
});
