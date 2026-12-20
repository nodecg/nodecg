import {
	loadNamespace as clientLoadNamespace,
	type TreeManifest,
} from "@nodecg/client";
import type {
	WidestCustomRoutes,
	WidestNamespaceFields,
	WidestPages,
} from "@nodecg/core";
import { Effect, ManagedRuntime, Path } from "effect";

import { nodecgBase } from "./base.ts";
import { getPageNamespacePath } from "./page-namespace-path.ts";

export const loadNamespace = async <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
>(
	manifest: TreeManifest<S, CustomRoutes, Pages>,
	options?: Pick<
		NonNullable<Parameters<typeof clientLoadNamespace>[1]>,
		"namespacePath" | "logLevel"
	>,
) => {
	const runtime = ManagedRuntime.make(Path.layer);
	const namespacePath = runtime.runSync(
		(typeof options?.namespacePath === "undefined"
			? getPageNamespacePath
			: Effect.succeed(options.namespacePath)
		).pipe(Effect.ensuring(runtime.disposeEffect)),
	);
	return clientLoadNamespace(manifest, {
		baseUrl: nodecgBase(),
		namespacePath,
		logLevel: options?.logLevel,
	});
};
