import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { build, normalizePath } from "vite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { type Mount, nodecg } from "../src/nodecg.ts";
import { stubMount, copyFixture } from "./setup.ts";

beforeEach(() => {
	vi.stubEnv("CI", "");
});

afterEach(() => {
	vi.unstubAllEnvs();
});

const buildProject = (project: string, mount: Mount) =>
	build({
		root: project,
		configFile: false,
		logLevel: "silent",
		plugins: [nodecg({ mount: { tsx: mount } })],
	});

const listHtmlFiles = (project: string) =>
	readdirSync(path.join(project, "dist"), { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".html"))
		.map(normalizePath)
		.toSorted();

test("mounts each component page from src", async () => {
	const project = copyFixture("base");
	const mount = stubMount();
	await buildProject(project, mount);
	expect(mount.mock.calls).to.have.deep.members([
		[
			{
				importPath: `${project}/src/browser/dashboard/pages/panel.tsx`,
				elementId: "nodecg-root",
			},
		],
		[
			{
				importPath: `${project}/src/browser/dashboard/pages/settings.tsx`,
				elementId: "nodecg-root",
			},
		],
	]);
});

test("builds each page into the project's dist", async () => {
	const project = copyFixture("base");
	await build({
		root: project,
		configFile: false,
		logLevel: "silent",
		plugins: [nodecg({ mount: { tsx: stubMount() } })],
		build: {
			minify: false,
			rolldownOptions: { output: { entryFileNames: "assets/[name].js" } },
		},
	});
	const dist = path.join(project, "dist");
	expect(listHtmlFiles(project)).toEqual([
		"dashboard/panel.html",
		"dashboard/settings.html",
		"graphics/top-banner.html",
	]);

	const panel = readFileSync(path.join(dist, "dashboard/panel.html"), "utf8");
	expect(panel).toContain('<div id="nodecg-root"></div>');
	expect(panel).toContain('src="/assets/dashboard/panel.js"');
	expect(
		readFileSync(path.join(dist, "assets/dashboard/panel.js"), "utf8"),
	).toContain('document.title = "mounted";');

	const banner = readFileSync(
		path.join(dist, "graphics/top-banner.html"),
		"utf8",
	);
	expect(banner).toContain("<title>Top Banner</title>");
	expect(banner).toContain('src="/assets/graphics/top-banner.js"');
	expect(
		readFileSync(path.join(dist, "assets/graphics/top-banner.js"), "utf8"),
	).toContain('console.log("top banner");');
});

test("builds the config's own input beside the pages", async () => {
	const objectProject = copyFixture("own-input");
	const arrayProject = copyFixture("own-input");
	const stringProject = copyFixture("own-input");
	await build({
		root: objectProject,
		configFile: false,
		logLevel: "silent",
		plugins: [nodecg({ mount: { tsx: stubMount() } })],
		input: { extra: path.join(objectProject, "extra.html") },
	});
	await build({
		root: arrayProject,
		configFile: false,
		logLevel: "silent",
		plugins: [nodecg({ mount: { tsx: stubMount() } })],
		input: [path.join(arrayProject, "extra.html")],
	});
	await build({
		root: stringProject,
		configFile: false,
		logLevel: "silent",
		plugins: [nodecg({ mount: { tsx: stubMount() } })],
		input: path.join(stringProject, "extra.html"),
	});
	expect(listHtmlFiles(objectProject)).toEqual([
		"dashboard/panel.html",
		"extra.html",
	]);
	expect(listHtmlFiles(arrayProject)).toEqual([
		"dashboard/panel.html",
		"extra.html",
	]);
	expect(listHtmlFiles(stringProject)).toEqual([
		"dashboard/panel.html",
		"extra.html",
	]);
});

test("writes the pages module", async () => {
	const project = copyFixture("base");
	await buildProject(project, stubMount());
	expect(readFileSync(path.join(project, "src/pages.gen.ts"), "utf8"))
		.toMatchInlineSnapshot(`
			"export const pages = {
				"dashboard": {
					"panel": {},
					"settings": {}
				},
				"graphics": {
					"top-banner": {}
				}
			} as const;
			"
		`);
});

test("fails on two files for one page", async () => {
	const project = copyFixture("duplicate-page");
	await expect(buildProject(project, stubMount())).rejects.toThrow(
		'Page "settings" in dashboard has more than one file',
	);
});

test("ignores a file with no mount", async () => {
	const project = copyFixture("orphan-file");
	await buildProject(project, stubMount());
	expect(readFileSync(path.join(project, "src/pages.gen.ts"), "utf8"))
		.toMatchInlineSnapshot(`
			"export const pages = {
				"dashboard": {
					"panel": {}
				},
				"graphics": {}
			} as const;
			"
		`);
});

test("refuses a stale pages module under CI", async () => {
	vi.stubEnv("CI", "true");
	const project = copyFixture("stale-pages-module");
	const file = path.join(project, "src/pages.gen.ts");
	const written = readFileSync(file, "utf8");
	await expect(buildProject(project, stubMount())).rejects.toThrow(
		`${file} does not match the page files`,
	);
	expect(readFileSync(file, "utf8")).toBe(written);
});

test("keeps a pages module that differs only in formatting", async () => {
	const project = copyFixture("formatted-pages-module");
	const file = path.join(project, "src/pages.gen.ts");
	const written = readFileSync(file, "utf8");
	await buildProject(project, stubMount());
	expect(readFileSync(file, "utf8")).toBe(written);
});

test("accepts a pages module that differs only in formatting under CI", async () => {
	vi.stubEnv("CI", "true");
	const project = copyFixture("formatted-pages-module");
	await expect(buildProject(project, stubMount())).resolves.toBeDefined();
});
