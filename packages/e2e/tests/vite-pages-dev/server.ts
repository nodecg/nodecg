import path from "node:path";

import { implementNamespace, loadNamespace } from "@nodecg/server";
import getPort from "get-port";

import { reportReady } from "../../src/server/report-ready.ts";
import { childManifest, pagesDevManifest } from "./manifest.ts";

process.env["E2E_HMR_PORT"] = String(await getPort());
process.env["E2E_CHILD_HMR_PORT"] = String(await getPort());

const root = implementNamespace(pagesDevManifest, {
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

const loaded = await loadNamespace(root, { onReady: reportReady });

loaded.start();
