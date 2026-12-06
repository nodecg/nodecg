import { once } from "node:events";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";

import { createServer } from "vite";
import {
	afterEach,
	assert,
	beforeEach,
	expect,
	onTestFinished,
	test,
	vi,
} from "vitest";

import { nodecg } from "../src/nodecg.ts";
import { stubMount, copyFixture } from "./setup.ts";

beforeEach(() => {
	vi.stubEnv("CI", "");
});

afterEach(() => {
	vi.unstubAllEnvs();
});

test("rewrites the pages module when a page file is added or removed", async () => {
	const project = copyFixture("base");
	const server = await createServer({
		root: project,
		configFile: false,
		logLevel: "silent",
		server: { middlewareMode: true, hmr: false },
		optimizeDeps: { noDiscovery: true },
		plugins: [nodecg({ mount: { tsx: stubMount() } })],
	});
	onTestFinished(() => server.close());

	const folder = path.join(project, "src/browser/dashboard/pages");
	const pagesModulePath = path.join(project, "src/pages.gen.ts");

	await vi.waitFor(() =>
		expect(Object.keys(server.watcher.getWatched())).toContain(folder),
	);

	const added = once(server.watcher, "change");
	writeFileSync(path.join(folder, "status.tsx"), "");
	await added;
	expect(readFileSync(pagesModulePath, "utf8")).toMatchInlineSnapshot(`
			"export const pages = {
				"dashboard": {
					"panel": {},
					"settings": {},
					"status": {}
				},
				"graphics": {
					"top-banner": {}
				}
			} as const;
			"
		`);

	const removed = once(server.watcher, "change");
	rmSync(path.join(folder, "panel.tsx"));
	await removed;
	expect(readFileSync(pagesModulePath, "utf8")).toMatchInlineSnapshot(`
			"export const pages = {
				"dashboard": {
					"settings": {},
					"status": {}
				},
				"graphics": {
					"top-banner": {}
				}
			} as const;
			"
		`);
});

const serveFixture = async (name: string) => {
	const server = await createServer({
		root: copyFixture(name),
		configFile: false,
		logLevel: "silent",
		server: { middlewareMode: true, hmr: false },
		optimizeDeps: { noDiscovery: true },
		plugins: [nodecg({ mount: { tsx: stubMount() } })],
	});
	onTestFinished(() => server.close());

	const httpServer = createHttpServer(server.middlewares);
	onTestFinished(() => {
		httpServer.close();
	});
	httpServer.listen(0);

	await once(httpServer, "listening");

	const address = httpServer.address();
	assert(address !== null && typeof address !== "string");
	return `http://localhost:${address.port}`;
};

test("serves each page and its files", async () => {
	const origin = await serveFixture("base");

	const panel = await fetch(`${origin}/dashboard/panel.html`);
	expect(await panel.text()).toContain('<div id="nodecg-root"></div>');

	const banner = await fetch(`${origin}/graphics/top-banner.html`);
	const bannerPage = await banner.text();
	expect(bannerPage).toContain("<title>Top Banner</title>");
	expect(bannerPage).toContain(
		'<script type="module" src="./top-banner/main.ts"></script>',
	);

	const bannerScript = await fetch(`${origin}/graphics/top-banner/main.ts`);
	expect(await bannerScript.text()).toContain('console.log("top banner");');
});

test("serves a page whose name has a space", async () => {
	const origin = await serveFixture("spaced-names");

	const panel = await fetch(`${origin}/dashboard/main%20panel.html`);
	expect(await panel.text()).toContain('<div id="nodecg-root"></div>');

	const banner = await fetch(`${origin}/graphics/top%20banner.html`);
	expect(await banner.text()).toContain("<title>Top Banner</title>");

	const bannerScript = await fetch(`${origin}/graphics/top%20banner/main.ts`);
	expect(await bannerScript.text()).toContain('console.log("top banner");');
});
