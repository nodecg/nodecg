import { Schema, SchemaGetter, SchemaTransformation } from "effect";

import {
	NamespacePath,
	NamespacePathFromString,
} from "./models/namespace-path.ts";

export const FrontendPathFromString = Schema.String.pipe(
	// "/namespaces/foo.bar/dashboard/main.html" -> ["", "namespaces", "foo.bar", "dashboard", "main.html"]
	Schema.decodeTo(Schema.Array(Schema.String), {
		decode: SchemaGetter.split({ separator: "/" }),
		encode: SchemaGetter.transform((segments) => segments.join("/")),
	}),
	// ["", "namespaces", "foo.bar", "dashboard", "main.html"] -> ["", "namespaces", ["foo", "bar"], "dashboard", "main.html"]
	Schema.decodeTo(
		Schema.TupleWithRest(
			Schema.Tuple([
				Schema.Literal(""),
				Schema.Literal("namespaces"),
				NamespacePathFromString,
			]),
			[Schema.String],
		),
		SchemaTransformation.passthroughSupertype(),
	),
	// ["", "namespaces", ["foo", "bar"], "dashboard", "main.html"] -> { namespace: ["foo", "bar"], rest: ["dashboard", "main.html"] }
	Schema.decodeTo(
		Schema.Struct({
			namespace: NamespacePath,
			rest: Schema.Array(Schema.String),
		}),
		{
			decode: SchemaGetter.transform(([, , namespace, ...rest]) => ({
				namespace,
				rest,
			})),
			encode: SchemaGetter.transform(
				({ namespace, rest }) =>
					["", "namespaces", namespace, ...rest] as const,
			),
		},
	),
);
