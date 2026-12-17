import { fileURLToPath } from "node:url";

import { formatNamespacePath, NamespacePathFromString } from "@nodecg/internal";
import { Effect, FileSystem, Option, Path, Schema } from "effect";
import { HttpRouter, HttpStaticServer } from "effect/http";

import { NamespaceRegistryService } from "../namespace-registry.ts";
import { config } from "../server-config.ts";
import {
	type NodeMiddleware,
	nodeMiddlewareToHttpApp,
} from "./node-connect-middleware.ts";
import { buildViteServer } from "./vite-dev-server.ts";

const encodeNamespacePath = Schema.encodeEffect(NamespacePathFromString);

const coerceToPath = (url: string | URL) => {
	if (url instanceof URL) {
		return fileURLToPath(url);
	}
	if (url.startsWith("file://")) {
		return fileURLToPath(url);
	}
	return url;
};

const isThirdPartyPath = Effect.fn(function* (path: string) {
	const fs = yield* FileSystem.FileSystem;
	const { normalize, sep } = yield* Path.Path;
	const realPath = yield* fs
		.realPath(path)
		.pipe(
			Effect.catchReason("PlatformError", "NotFound", () =>
				Effect.succeed(normalize(path)),
			),
		);
	return realPath.split(sep).includes("node_modules");
});

export const frontendRoutes = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const registry = yield* NamespaceRegistryService;
		const dev = yield* config.dev;
		for (const [path, { frontend }] of registry) {
			if (typeof frontend === "undefined") {
				continue;
			}
			const segment = yield* encodeNamespacePath(path).pipe(
				Effect.catchTag("SchemaError", Effect.die),
			);
			const prefix = `/namespaces/${segment}`;
			const spa = frontend.spa ?? false;
			const vitePath =
				dev && typeof frontend.vite !== "undefined"
					? Option.some(coerceToPath(frontend.vite))
					: Option.none();
			const isThirdParty =
				Option.isSome(vitePath) && (yield* isThirdPartyPath(vitePath.value));
			if (Option.isSome(vitePath) && !isThirdParty) {
				const { default: getPort, portNumbers } = yield* Effect.promise(
					() => import("get-port"),
				);
				const devServer = yield* buildViteServer({
					path: vitePath.value,
					prefix,
					spa,
					hmrPort: yield* Effect.promise(() =>
						getPort({ port: portNumbers(24789, 65535) }),
					),
				});
				if (Option.isNone(devServer)) {
					continue;
				}
				// Vite runs these middlewares under HTTP/2 too, but types them for node:http only.
				const middlewares = devServer.value.middlewares as NodeMiddleware;
				yield* router
					.prefixed(prefix)
					.add("*", "/*", nodeMiddlewareToHttpApp(middlewares));
			} else {
				const roots = frontend.dir.map(coerceToPath);
				const apps = yield* Effect.forEach(roots, (root) =>
					HttpStaticServer.make({ root, spa: false }),
				);
				if (spa) {
					apps.push(
						...(yield* Effect.forEach(roots, (root) =>
							HttpStaticServer.make({ root, spa: true }),
						)),
					);
				}
				yield* router.prefixed(prefix).add(
					"GET",
					"/*",
					apps.reduce((acc, next) =>
						acc.pipe(
							Effect.catchIf(
								(error) => error.reason._tag === "RouteNotFound",
								() => next,
							),
						),
					),
				);
			}
			yield* Effect.logInfo(
				`Serving frontend for "${formatNamespacePath(path)}" at ${prefix}/`,
			);
		}
	}),
);
