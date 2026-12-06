import { defineConfig } from "tsdown";

export default defineConfig({
	entry: {
		index: "src/_export.ts",
		react: "src/react/_export.ts",
	},
	platform: "node",
});
