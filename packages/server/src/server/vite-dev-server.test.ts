import { realpathSync } from "node:fs";
import { createServer, type Server } from "node:http";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { testLayer } from "@nodecg-private/test-utils";
import {
	ByteSize,
	ConfigProvider,
	Effect,
	FileSystem,
	Layer,
	Option,
} from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import getPort from "get-port";
import { assert, describe, expect } from "vitest";

import { UrlPath } from "./url-path.ts";
import { buildViteServer } from "./vite-dev-server.ts";

const test = testLayer(
	Layer.mergeAll(
		NodeFileSystem.layer,
		NodePath.layer,
		UrlPath.layer,
		FetchHttpClient.layer,
		ConfigProvider.layer(
			ConfigProvider.fromEnvRecord({ BASE_URL: "http://localhost:3000/sub" }),
		),
	),
);

const writeFrontend = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	// Vite rejects "~" short name paths on Windows
	const root = realpathSync.native(yield* fs.makeTempDirectoryScoped());
	yield* fs.writeFileString(
		`${root}/index.html`,
		"<html><head><title>t</title></head><body>dev</body></html>",
	);
	yield* fs.writeFileString(`${root}/app.js`, "console.log(1);");
	return root;
});

const startDevServer = Effect.fnUntraced(function* (path: string) {
	const devServer = yield* buildViteServer({
		path,
		prefix: "/namespaces/ns",
		spa: false,
		hmrPort: yield* Effect.promise(() => getPort()),
	});
	assert(Option.isSome(devServer));
	const server = yield* Effect.acquireRelease(
		Effect.callback<Server>((resume) => {
			const server = createServer((req, res) => {
				devServer.value.middlewares(req, res, () => {
					res.statusCode = 404;
					res.end();
				});
			});
			server.listen(0, () => {
				resume(Effect.succeed(server));
			});
		}),
		(server) =>
			Effect.callback<void>((resume) => {
				server.close(() => {
					resume(Effect.void);
				});
			}),
	);
	const address = server.address();
	if (address === null || typeof address === "string") {
		return yield* Effect.die("expected address object");
	}
	return `http://localhost:${address.port}`;
});

const request = (origin: string, path: string) =>
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient;
		const response = yield* client.get(`${origin}${path}`);
		return { status: response.status, body: yield* response.text };
	});

describe("buildViteServer", () => {
	test(
		"serves the index under the configured base",
		Effect.gen(function* () {
			const root = yield* writeFrontend;
			const origin = yield* startDevServer(root);
			const response = yield* request(origin, "/sub/namespaces/ns/");
			expect(response.status).toBe(200);
			expect(response.body).toContain("dev");
		}),
	);

	test(
		"serves an asset under the configured base",
		Effect.gen(function* () {
			const root = yield* writeFrontend;
			const origin = yield* startDevServer(root);
			const response = yield* request(origin, "/sub/namespaces/ns/app.js");
			expect(response.status).toBe(200);
		}),
	);

	test(
		"loads a config file",
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* writeFrontend;
			yield* fs.makeDirectory(`${root}/config`);
			const configFile = `${root}/config/custom.config.mjs`;
			yield* fs.writeFileString(
				configFile,
				`export default { root: ${JSON.stringify(root)} };`,
			);
			const origin = yield* startDevServer(configFile);
			const response = yield* request(origin, "/sub/namespaces/ns/");
			expect(response.status).toBe(200);
			expect(response.body).toContain("dev");
		}),
	);

	test(
		"keeps the hot reload port a config file sets",
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* writeFrontend;
			const port = yield* Effect.promise(() => getPort());
			const configFile = `${root}/vite.config.mjs`;
			yield* fs.writeFileString(
				configFile,
				`export default { root: ${JSON.stringify(root)}, server: { ws: { port: ${port} } } };`,
			);
			const devServer = yield* buildViteServer({
				path: configFile,
				prefix: "/frontend/namespaces/ns",
				spa: false,
				hmrPort: yield* Effect.promise(() => getPort()),
			});
			assert(Option.isSome(devServer));
			expect(devServer.value.config.server.ws).toMatchObject({ port });
		}),
	);

	test(
		"fails when the path does not exist",
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();
			const error = yield* buildViteServer({
				path: `${dir}/missing`,
				prefix: "/namespaces/ns",
				spa: false,
				hmrPort: 24789,
			}).pipe(Effect.flip);
			expect(error).toMatchObject({
				_tag: "PlatformError",
				reason: { _tag: "NotFound", method: "stat" },
			});
		}),
	);

	test(
		"builds nothing for a path that is neither a file nor a directory",
		Effect.gen(function* () {
			const fifo: FileSystem.File.Info = {
				type: "FIFO",
				mtime: Option.none(),
				atime: Option.none(),
				birthtime: Option.none(),
				dev: 0n,
				ino: Option.none(),
				mode: 0,
				nlink: Option.none(),
				uid: Option.none(),
				gid: Option.none(),
				rdev: Option.none(),
				size: ByteSize.bytes(0),
				blksize: Option.none(),
				blocks: Option.none(),
			};
			const devServer = yield* buildViteServer({
				path: "/fifo",
				prefix: "/namespaces/ns",
				spa: false,
				hmrPort: 24789,
			}).pipe(
				Effect.provideService(
					FileSystem.FileSystem,
					FileSystem.makeNoop({ stat: () => Effect.succeed(fifo) }),
				),
			);
			expect(devServer).toEqual(Option.none());
		}),
	);
});
