import { Effect, Schema } from "effect";

import { FrontendPathFromString } from "./frontend-path.ts";
import type { FileSafeName } from "./models/file-safe-name.ts";
import type { NamespacePath } from "./models/namespace-path.ts";

export const PageGroup = Schema.Literals(["dashboard", "graphics"]);
export type PageGroup = typeof PageGroup.Type;

type PageGroupRule = "Not a page group";

export type UnknownPageGroupKeys<T> = {
	[K in keyof T as K extends PageGroup ? never : K]: PageGroupRule;
};

const encodeFrontendPath = Schema.encodeEffect(FrontendPathFromString);

export const pagePath = (
	namespace: NamespacePath,
	group: PageGroup,
	name: FileSafeName,
) =>
	encodeFrontendPath({ namespace, rest: [group, `${name}.html`] }).pipe(
		Effect.catchTag("SchemaError", Effect.die),
	);
