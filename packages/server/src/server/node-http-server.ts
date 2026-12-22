// @effect-diagnostics-next-line nodeBuiltinImport:off
import { createServer } from "node:http";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { Effect, Layer } from "effect";
import { HttpServer } from "effect/http";

import { config } from "../server-config.ts";

export const makeNodeHttpServer = Effect.fn("makeNodeHttpServer")(function* () {
	const port = yield* config.port;
	return NodeHttpServer.layer(createServer, {
		port,
		gracefulShutdownTimeout: "3 seconds",
	});
});

export const reportReady = <A, E, R, ReadyE>(
	serve: Layer.Layer<A, E, R>,
	onReady: (address: string) => Effect.Effect<void, ReadyE>,
) =>
	Layer.effectDiscard(HttpServer.addressFormattedWith(onReady)).pipe(
		Layer.provideMerge(serve),
	);
