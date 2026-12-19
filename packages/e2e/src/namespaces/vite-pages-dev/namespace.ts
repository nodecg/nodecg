import path from "node:path";

import { implementNamespace } from "@nodecg/server";
import getPort from "get-port";

import { childManifest, pagesDevManifest } from "./manifest.ts";

process.env["E2E_HMR_PORT"] = String(await getPort());
process.env["E2E_CHILD_HMR_PORT"] = String(await getPort());

export const vitePagesDev = implementNamespace(pagesDevManifest, {
	frontend: {
		dir: [],
		vite: path.join(import.meta.dirname, "vite.config.ts"),
	},
	children: {
		child: implementNamespace(childManifest, {
			frontend: {
				dir: [],
				vite: path.join(import.meta.dirname, "child", "vite.config.ts"),
			},
		}),
	},
});
