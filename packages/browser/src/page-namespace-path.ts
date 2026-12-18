import { FrontendPathFromString } from "@nodecg/internal";
import { Effect, Path, Schema } from "effect";
import { Url } from "effect/http";

import { nodecgBase } from "./base.ts";

const decodeFrontendPath = Schema.decodeEffect(FrontendPathFromString);

export class UnknownPageNamespace extends Schema.TaggedError<UnknownPageNamespace>()(
	"UnknownPageNamespace",
	{ url: Schema.String },
) {
	override readonly message = `"${this.url}" is not the URL of a namespace's page`;
}

export const getPageNamespacePath = Effect.gen(function* () {
	const path = yield* Path.Path;
	const base = yield* Effect.fromResult(
		Url.fromString(nodecgBase() ?? location.origin),
	);
	const { namespace } = yield* decodeFrontendPath(
		`/${path.relative(base.pathname, location.pathname)}`,
	);
	return namespace;
}).pipe(
	Effect.catchTag(["IllegalArgumentError", "SchemaError"], () =>
		Effect.fail(UnknownPageNamespace.make({ url: location.href })),
	),
);
