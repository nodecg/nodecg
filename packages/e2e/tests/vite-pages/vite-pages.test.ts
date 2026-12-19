import { loadNamespace } from "@nodecg/client";
import { assert, expect, onTestFinished, test, vi } from "vitest";

import { suiteBase } from "../../src/client/suite-base.ts";
import { parentManifest } from "../../src/namespaces/vite-pages/manifest.ts";

const base = suiteBase("vite-pages");

const framePage = (url: string) => {
	const frame = document.createElement("iframe");
	frame.src = url;
	document.body.append(frame);
	onTestFinished(() => frame.remove());
	return frame;
};

test("the parent loads a child's component page", async () => {
	const root = await loadNamespace(parentManifest, { baseUrl: base });
	onTestFinished(root.dispose);
	const { pages } = root.children;

	const frame = framePage(pages.page.dashboard.panel.url);

	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Panel",
		),
	);
});

test("the parent loads a child's HTML page", async () => {
	const root = await loadNamespace(parentManifest, { baseUrl: base });
	onTestFinished(root.dispose);
	const { pages } = root.children;

	const frame = framePage(pages.page.graphics.banner.url);

	await vi.waitFor(() => {
		const text = frame.contentDocument?.querySelector("p");
		assert(text);
		expect(text.textContent).toBe("Banner");
		expect(getComputedStyle(text).color).toBe("rgb(0, 128, 0)");
	});
});

test("a page loads the namespace it is served from", async () => {
	const root = await loadNamespace(parentManifest, { baseUrl: base });
	onTestFinished(root.dispose);
	const { pages } = root.children;

	const parentFrame = framePage(root.page.dashboard.value.url);
	const childFrame = framePage(pages.page.dashboard.value.url);

	await vi.waitFor(
		() => {
			expect(
				parentFrame.contentDocument?.querySelector("h1")?.textContent,
			).toBe("Parent");
			expect(childFrame.contentDocument?.querySelector("h1")?.textContent).toBe(
				"Child",
			);
		},
		{ timeout: 5000 },
	);
});
