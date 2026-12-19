import { Effect, FileSystem, Match, Option, Path } from "effect";

import { config } from "../server-config.ts";
import { UrlPath } from "./url-path.ts";

export const buildViteServer = Effect.fnUntraced(function* (options: {
	readonly path: string;
	readonly prefix: string;
	readonly spa: boolean;
	readonly hmrPort: number;
}) {
	const fs = yield* FileSystem.FileSystem;
	const { type } = yield* fs.stat(options.path);
	const location = Match.value(type).pipe(
		Match.when("Directory", () =>
			Option.some({ root: options.path, configFile: undefined }),
		),
		Match.when("File", () =>
			Option.some({ root: undefined, configFile: options.path }),
		),
		Match.orElse(() => Option.none()),
	);
	if (Option.isNone(location)) {
		return Option.none();
	}
	const { pathname: basePath } = yield* config.baseUrl;
	const urlPath = yield* UrlPath;
	const path = yield* Path.Path;
	const { createServer } = yield* Effect.promise(() => import("vite"));
	const server = yield* Effect.acquireRelease(
		Effect.promise(() =>
			createServer({
				root: location.value.root,
				configFile: location.value.configFile,
				configLoader: "native",
				base: urlPath.join(basePath, options.prefix),
				appType: options.spa ? "spa" : "mpa",
				plugins: [
					{
						name: "nodecg:dev-server",
						config: ({ root, server, cacheDir }) => {
							const ws = server?.ws;
							const connectionKeys = [
								"protocol",
								"host",
								"port",
								"clientPort",
								"server",
							] as const;
							const hasOwnConnection =
								ws === false ||
								(typeof ws === "object" &&
									connectionKeys.some((key) => ws[key] !== undefined));
							return {
								cacheDir:
									cacheDir ??
									path.resolve(root ?? ".", "node_modules", ".vite"),
								server: hasOwnConnection
									? undefined
									: { ws: { port: options.hmrPort } },
							};
						},
					},
				],
				server: { middlewareMode: true },
			}),
		),
		(server) => Effect.promise(() => server.close()),
	);
	return Option.some(server);
});
