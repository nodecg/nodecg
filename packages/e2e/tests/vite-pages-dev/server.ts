import path from "node:path";

import { implementNamespace, loadNamespace } from "@nodecg/server";

import { reportReady } from "../../src/server/report-ready.ts";
import { pagesDevManifest } from "./manifest.ts";

const root = implementNamespace(pagesDevManifest, {
	frontend: {
		dir: [],
		vite: path.join(import.meta.dirname, "vite.config.ts"),
	},
});

const loaded = await loadNamespace(root, { onReady: reportReady });

loaded.start();
