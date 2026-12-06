import { nodecg } from "@nodecg/vite";
import { reactMount } from "@nodecg/vite/react";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	base: "./",
	plugins: [react(), nodecg({ mount: { tsx: reactMount } })],
	input: { dashboard: "dashboard.html", graphics: "graphics.html" },
});
