import path from "node:path";

import { nodecg } from "@nodecg/vite";
import { reactMount } from "@nodecg/vite/react";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const suiteDir = process.env["E2E_SUITE_DIR"];
if (typeof suiteDir === "undefined") {
	throw new Error("E2E_SUITE_DIR is not set");
}

export default defineConfig({
	root: path.join(suiteDir, "src/browser/child"),
	server: { ws: { port: Number(process.env["E2E_CHILD_HMR_PORT"]) } },
	plugins: [react(), nodecg({ mount: { tsx: reactMount } })],
});
