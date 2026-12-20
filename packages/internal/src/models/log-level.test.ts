import { it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { describe, expect } from "vitest";

import { LogLevelSchema } from "./log-level.ts";

const decode = Schema.decodeEffect(LogLevelSchema);

describe("LogLevelSchema", () => {
	it.effect.each(["debug", "DEBUG", "Debug"])("reads %s as Debug", (level) =>
		Effect.gen(function* () {
			const logLevel = yield* decode(level);
			expect(logLevel).toBe("Debug");
		}),
	);

	it.effect("rejects an unknown level", () =>
		Effect.gen(function* () {
			const error = yield* decode("verbose").pipe(Effect.flip);
			expect(error).toBeInstanceOf(Schema.SchemaError);
		}),
	);
});
