import { type Context, Effect, flow } from "effect";

import {
	formatNamespacePath,
	type NamespacePath,
} from "./models/namespace-path.ts";

export const makeNamespaceLogger = (
	services: Context.Context<never>,
	namespace: NamespacePath,
) => {
	const annotate = Effect.annotateLogs(
		"namespace",
		formatNamespacePath(namespace),
	);
	const run = Effect.runSyncWith(services);

	return {
		trace: flow(Effect.logTrace, annotate, run),
		debug: flow(Effect.logDebug, annotate, run),
		info: flow(Effect.logInfo, annotate, run),
		warn: flow(Effect.logWarning, annotate, run),
		error: flow(Effect.logError, annotate, run),
	};
};

export type NamespaceLogger = ReturnType<typeof makeNamespaceLogger>;
