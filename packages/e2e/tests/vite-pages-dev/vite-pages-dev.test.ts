import { loadNamespace } from "@nodecg/client";
import { expect, onTestFinished, test, vi } from "vitest";

import { suiteBase } from "../../src/client/suite-base.ts";
import { pagesDevManifest } from "./manifest.ts";

test("loads a component page through Vite", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	const frame = document.createElement("iframe");
	frame.src = root.page.dashboard.panel.url;
	document.body.append(frame);
	onTestFinished(() => frame.remove());

	await vi.waitFor(
		() =>
			expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
				"Panel",
			),
		{ timeout: 5000 },
	);
});
