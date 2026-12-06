import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { PageGroup } from "@nodecg/internal";
import { normalizePath, type Plugin, runnerImport } from "vite";

export type Mount = (module: {
	readonly importPath: string;
	readonly elementId: string;
}) => string;

const rootElementId = "nodecg-root";

const htmlTemplate = `<!doctype html>
<html>
	<head>
		<meta charset="UTF-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1.0" />
	</head>
	<body>
		<div id="${rootElementId}"></div>
	</body>
</html>
`;

const collectPages = ({
	root,
	mounts,
}: {
	readonly root: string;
	readonly mounts: ReadonlyMap<string, Mount>;
}) => {
	const mountScripts = new Map<string, string>();
	const outputPaths = new Map<string, string>();

	const groups = PageGroup.literals.map((groupName) => {
		// TODO: currently hardcoded to "src/browser/{dashboard,graphics}/pages"
		const sourceFolder = path.posix.join("src", "browser", groupName, "pages");
		const folder = path.join(root, sourceFolder);
		const files = existsSync(folder)
			? readdirSync(folder, { withFileTypes: true })
					.filter((entry) => entry.isFile())
					.map((entry) => entry.name)
			: [];
		const names: Array<string> = [];
		for (const file of files) {
			const extension = path.extname(file);
			const name = path.basename(file, extension);
			if (extension !== ".html") {
				const mount = mounts.get(extension.slice(1));
				if (typeof mount === "undefined") {
					continue;
				}
				const htmlPath = path.join(folder, `${name}.html`);
				mountScripts.set(
					normalizePath(htmlPath),
					mount({
						importPath: normalizePath(path.join(folder, file)),
						elementId: rootElementId,
					}),
				);
			}
			if (names.includes(name)) {
				throw new Error(
					`Page "${name}" in ${groupName} has more than one file`,
				);
			}
			names.push(name);
			outputPaths.set(
				path.posix.join(sourceFolder, `${name}.html`),
				path.posix.join(groupName, `${name}.html`),
			);
		}
		return { groupName, folder, sourceFolder, names: names.toSorted() };
	});

	return { groups, mountScripts, outputPaths };
};

const writePagesModule = async (
	root: string,
	{ groups }: ReturnType<typeof collectPages>,
) => {
	// TODO: currently hardcoded to "src/pages.gen.ts"
	const pagesModulePath = path.join(root, "src", "pages.gen.ts");
	const pages = Object.fromEntries(
		groups.map(({ groupName, names }) => [
			groupName,
			Object.fromEntries(names.map((name) => [name, {}])),
		]),
	);
	const existing = await runnerImport<{ readonly pages: unknown }>(
		pagesModulePath,
	)
		.then(({ module }) => module.pages)
		.catch(() => undefined);
	if (isDeepStrictEqual(existing, pages)) {
		return;
	}
	if (process.env["CI"]) {
		throw new Error(`${pagesModulePath} does not match the page files`);
	}
	mkdirSync(path.dirname(pagesModulePath), { recursive: true });
	writeFileSync(
		pagesModulePath,
		`export const pages = ${JSON.stringify(pages, null, "\t")} as const;\n`,
	);
};

export function nodecg(options: {
	readonly mount: Readonly<Record<string, Mount>>;
}): Plugin {
	const mounts = new Map(Object.entries(options.mount));

	let root: string;
	let relativeBase: boolean;
	let pages: ReturnType<typeof collectPages>;

	return {
		name: "nodecg",

		async config(config) {
			root = path.resolve(config.root ?? process.cwd());
			pages = collectPages({ root, mounts });
			await writePagesModule(root, pages);

			const userRenderBuiltUrl = config.experimental?.renderBuiltUrl;

			return {
				input: Object.fromEntries(
					pages.groups.flatMap(({ groupName, folder, names }) =>
						names.map((name) => [
							path.posix.join(groupName, name),
							path.join(folder, `${name}.html`),
						]),
					),
				),
				experimental: {
					renderBuiltUrl(assetPath, context) {
						const userUrl = userRenderBuiltUrl?.(assetPath, context);
						if (typeof userUrl !== "undefined") {
							return userUrl;
						}
						if (!relativeBase || context.hostType !== "html") {
							return undefined;
						}
						const outputPath = pages.outputPaths.get(context.hostId);
						return typeof outputPath === "undefined"
							? undefined
							: path.posix.relative(path.posix.dirname(outputPath), assetPath);
					},
				},
			};
		},

		configResolved(config) {
			// Vite resolves relative base to "./": https://vite.dev/guide/build#relative-base
			relativeBase = config.base === "./";
		},

		generateBundle: {
			order: "post",
			handler(_options, bundle) {
				for (const [sourcePath, outputPath] of pages.outputPaths) {
					const page = bundle[sourcePath];
					if (typeof page !== "undefined") {
						page.fileName = outputPath;
					}
				}
			},
		},

		async watchChange(file, { event }) {
			if (
				this.environment.name !== "client" ||
				event === "update" ||
				!pages.groups.some(
					({ folder }) => normalizePath(folder) === path.posix.dirname(file),
				)
			) {
				return;
			}
			pages = collectPages({ root, mounts });
			await writePagesModule(root, pages);
		},

		configureServer(server) {
			const { base } = server.config;
			server.middlewares.use((request, response, next) => {
				const { pathname, search } = new URL(
					request.url ?? "/",
					"http://example.com",
				);
				const requestPath = path.posix.relative(base, decodeURI(pathname));
				const group = pages.groups.find(({ groupName }) =>
					requestPath.startsWith(`${groupName}/`),
				);
				if (typeof group === "undefined") {
					next();
					return;
				}
				const sourcePath = path.posix.join(
					group.sourceFolder,
					path.posix.relative(group.groupName, requestPath),
				);
				const file = path.join(root, sourcePath);
				if (pages.mountScripts.has(normalizePath(file))) {
					server
						.transformIndexHtml(
							encodeURI(path.posix.join("/", sourcePath)),
							htmlTemplate,
							request.originalUrl,
						)
						.then((transformed) => {
							response.setHeader("Content-Type", "text/html");
							response.end(transformed);
						})
						.catch(next);
					return;
				}
				if (existsSync(file)) {
					request.url = encodeURI(path.posix.join(base, sourcePath)) + search;
				}
				next();
			});
		},

		resolveId(source) {
			const id = normalizePath(source);
			return pages.mountScripts.has(id) ? id : null;
		},

		load(id) {
			return pages.mountScripts.has(id) ? htmlTemplate : null;
		},

		transformIndexHtml: {
			order: "pre",
			handler(_html, { filename }) {
				const script = pages.mountScripts.get(filename);
				if (typeof script === "undefined") {
					return;
				}
				return [
					{
						tag: "script",
						attrs: { type: "module" },
						children: script,
						injectTo: "body",
					},
				];
			},
		},
	};
}
