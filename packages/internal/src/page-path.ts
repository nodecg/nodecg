import { Effect, Schema } from "effect";

import type { FileSafeName } from "./models/file-safe-name.ts";
import {
	type NamespacePath,
	NamespacePathFromString,
} from "./models/namespace-path.ts";

export const PageGroup = Schema.Literals(["dashboard", "graphics"]);
export type PageGroup = typeof PageGroup.Type;

type PageGroupRule = "Not a page group";

export type UnknownPageGroupKeys<T> = {
	[K in keyof T as K extends PageGroup ? never : K]: PageGroupRule;
};

const encodeNamespacePath = Schema.encodeEffect(NamespacePathFromString);

export const pagePath = Effect.fnUntraced(function* (
	namespace: NamespacePath,
	group: PageGroup,
	name: FileSafeName,
) {
	const segment = yield* encodeNamespacePath(namespace).pipe(
		Effect.catchTag("SchemaError", Effect.die),
	);
	return `/frontend/namespaces/${segment}/${group}/${name}.html` as const;
});
