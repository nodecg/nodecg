import { it } from "@effect/vitest";
import { Cause, Effect, Layer, Logger, type LogLevel, Schema } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { describe, expect, onTestFinished } from "vitest";

import { logServerError } from "./log-server-error.ts";

class Unmapped extends Schema.TaggedError<Unmapped>()("Unmapped", {}) {}

const routes = Layer.mergeAll(
	HttpRouter.add("GET", "/ok", HttpServerResponse.text("ok")),
	HttpRouter.add("GET", "/die", Effect.die("boom")),
	HttpRouter.add("GET", "/fail", Unmapped.make()),
	HttpRouter.add("GET", "/interrupt", Effect.interrupt),
);

interface Line {
	readonly logLevel: LogLevel.LogLevel;
	readonly message: unknown;
	readonly cause: Cause.Cause<unknown>;
}

const request = (path: string) => {
	const lines: Array<Line> = [];
	const logger = Logger.make(({ logLevel, message, cause }) => {
		lines.push({ logLevel, message, cause });
	});
	const { handler, dispose } = HttpRouter.toWebHandler(
		routes.pipe(Layer.provideMerge(Logger.layer([logger]))),
		{ disableLogger: true, middleware: logServerError },
	);
	onTestFinished(dispose);
	return Effect.promise(() =>
		handler(new Request(`http://localhost${path}`)),
	).pipe(Effect.as(lines));
};

describe("logServerError", () => {
	it.effect.each(["/ok", "/missing", "/interrupt"])(
		"logs nothing for %s",
		(path) =>
			Effect.gen(function* () {
				const lines = yield* request(path);

				expect(lines).toEqual([]);
			}),
	);

	it.effect.each([
		{ path: "/die", cause: Cause.die("boom") },
		{ path: "/fail", cause: Cause.fail(Unmapped.make()) },
	])("logs $path at error", ({ path, cause }) =>
		Effect.gen(function* () {
			const lines = yield* request(path);

			expect(lines).toEqual([
				{
					logLevel: "Error",
					message: ["Server error while handling request"],
					cause,
				},
			]);
		}),
	);
});
