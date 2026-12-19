import { loadNamespace } from "@nodecg/client";
import { assert, expect, onTestFailed, onTestFinished, test, vi } from "vitest";
import { commands } from "vitest/browser";

import { suiteBase } from "../../src/client/suite-base.ts";
import { pagesDevManifest } from "../../src/namespaces/vite-pages-dev/manifest.ts";

const framePage = (url: string) => {
	const frame = document.createElement("iframe");
	frame.src = url;
	document.body.append(frame);
	onTestFinished(() => frame.remove());
	return frame;
};

test("loads a component page through Vite", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	const frame = framePage(root.page.dashboard.panel.url);

	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Panel",
		),
	);
});

test("loads a page's link out of its folder", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	const frame = framePage(root.page.graphics.banner.url);

	await vi.waitFor(() => {
		const heading = frame.contentDocument?.querySelector("h1");
		assert(heading);
		expect(getComputedStyle(heading).color).toBe("rgb(0, 128, 0)");
	});
});

test("hot-reloads a component edit", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	await commands.watchHotReloadClient();
	const frame = framePage(root.page.dashboard.panel.url);
	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Panel",
		),
	);
	await commands.waitHotReloadClient();
	const panelDocument = frame.contentDocument;

	const panelPath = "src/browser/dashboard/pages/panel.tsx";
	const source = await commands.readSuiteFile("vite-pages-dev", panelPath);
	onTestFinished(() =>
		commands.writeSuiteFile("vite-pages-dev", panelPath, source),
	);
	await commands.writeSuiteFile(
		"vite-pages-dev",
		panelPath,
		source.replace("<h1>Panel</h1>", "<h1>Panel edited</h1>"),
	);

	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Panel edited",
		),
	);
	expect(frame.contentDocument).toBe(panelDocument);
});

test("loads a child's component page through its own Vite", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	const frame = framePage(root.children.child.page.dashboard.panel.url);

	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Child",
		),
	);
});

test("hot-reloads a child's component edit", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	await commands.watchHotReloadClient();
	const frame = framePage(root.children.child.page.dashboard.panel.url);
	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Child",
		),
	);
	await commands.waitHotReloadClient();
	const panelDocument = frame.contentDocument;

	const panelPath = "src/browser/child/src/browser/dashboard/pages/panel.tsx";
	const source = await commands.readSuiteFile("vite-pages-dev", panelPath);
	onTestFinished(() =>
		commands.writeSuiteFile("vite-pages-dev", panelPath, source),
	);
	await commands.writeSuiteFile(
		"vite-pages-dev",
		panelPath,
		source.replace("<h1>Child</h1>", "<h1>Child edited</h1>"),
	);

	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Child edited",
		),
	);
	expect(frame.contentDocument).toBe(panelDocument);
});

test("picks up a page file added or removed while running", async () => {
	const root = await loadNamespace(pagesDevManifest, {
		baseUrl: suiteBase("vite-pages-dev"),
	});
	onTestFinished(root.dispose);
	const statusUrl = new URL("status.html", root.page.dashboard.panel.url).href;
	const statusPath = "src/browser/dashboard/pages/status.tsx";

	await commands.writeSuiteFile(
		"vite-pages-dev",
		statusPath,
		"export default function Status() {\n\treturn <h1>Status</h1>;\n}\n",
	);
	onTestFailed(() => commands.removeSuiteFile("vite-pages-dev", statusPath));
	await vi.waitFor(
		async () => expect((await fetch(statusUrl)).status).toBe(200),
		{ timeout: 5000 },
	);
	const frame = framePage(statusUrl);
	await vi.waitFor(() =>
		expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
			"Status",
		),
	);

	await commands.removeSuiteFile("vite-pages-dev", statusPath);
	await vi.waitFor(
		async () => expect((await fetch(statusUrl)).status).toBe(404),
		{ timeout: 5000 },
	);
});
