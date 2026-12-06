import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { implementNamespace, loadNamespace } from "@nodecg/server";
import { build } from "vite";

import { reportReady } from "../../src/server/report-ready.ts";
import { pagesManifest, parentManifest } from "./manifest.ts";

const pagesDir = mkdtempSync(path.join(tmpdir(), "e2e-vite-pages-"));
process.on("exit", () => {
	rmSync(pagesDir, { recursive: true, force: true });
});
await build({
	configFile: path.join(import.meta.dirname, "vite.config.ts"),
	logLevel: "silent",
	base: "./",
	build: { outDir: pagesDir, emptyOutDir: true },
});

const parent = implementNamespace(parentManifest, {
	children: {
		pages: implementNamespace(pagesManifest, {
			frontend: { dir: [pagesDir] },
		}),
	},
});

const loaded = await loadNamespace(parent, { onReady: reportReady });

loaded.start();
