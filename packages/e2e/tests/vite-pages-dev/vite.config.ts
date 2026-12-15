import { nodecg } from "@nodecg/vite";
import { reactMount } from "@nodecg/vite/react";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = process.env["E2E_SUITE_DIR"];
if (typeof root === "undefined") {
	throw new Error("E2E_SUITE_DIR is not set");
}

export default defineConfig({
	root,
	plugins: [react(), nodecg({ mount: { tsx: reactMount } })],
});
