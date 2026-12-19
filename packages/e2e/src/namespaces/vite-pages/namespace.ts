import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { implementNamespace } from "@nodecg/server";
import { build } from "vite";

import { pagesManifest, vitePagesManifest } from "./manifest.ts";

const pagesDir = mkdtempSync(path.join(tmpdir(), "e2e-vite-pages-"));
process.on("exit", () => {
	rmSync(pagesDir, { recursive: true, force: true });
});
await build({
	configFile: path.join(import.meta.dirname, "vite.config.ts"),
	logLevel: "silent",
	build: { outDir: pagesDir, emptyOutDir: true },
});

export const vitePages = implementNamespace(vitePagesManifest, {
	seedReplicant: { value: () => "Parent" },
	frontend: { dir: [pagesDir] },
	children: {
		pages: implementNamespace(pagesManifest, {
			seedReplicant: { value: () => "Child" },
			frontend: { dir: [pagesDir] },
		}),
	},
});
