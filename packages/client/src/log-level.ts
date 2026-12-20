import { LogLevelSchema } from "@nodecg/internal";
import { Effect, Layer, References, Schema } from "effect";

export class UnknownLogLevel extends Schema.TaggedError<UnknownLogLevel>()(
	"UnknownLogLevel",
	{ logLevel: Schema.String },
) {
	override readonly message = `"${this.logLevel}" is not a log level`;
}

const decodeLogLevel = Schema.decodeEffect(LogLevelSchema);

export const minimumLogLevel = (option?: string) => {
	const logLevel = option || "info";
	return Layer.effect(
		References.MinimumLogLevel,
		decodeLogLevel(logLevel).pipe(
			Effect.catchTag("SchemaError", () =>
				Effect.fail(UnknownLogLevel.make({ logLevel })),
			),
		),
	);
};
