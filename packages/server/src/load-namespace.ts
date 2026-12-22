import { on } from "node:events";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type {
	InferNamespace,
	WidestCustomRoutes,
	WidestNamespaceFields,
	WidestNamespaceManifest,
} from "@nodecg/core";
import {
	findCaseClash,
	formatNamespacePath,
	NamespacePath,
	PageGroup,
	sharedNamespacePath,
} from "@nodecg/internal";
import {
	type ApplyLambdaToObjectValues,
	mapEffectValues,
	mapValues,
} from "@nodecg/internal/utils";
import {
	Array,
	ConfigProvider,
	Effect,
	Exit,
	Formatter,
	HashMap,
	type HKT,
	Layer,
	Logger,
	ManagedRuntime,
	Option,
	References,
	Schema,
	Scope,
	Stream,
} from "effect";
import { HttpRouter, UrlParams } from "effect/http";
import { Reactivity } from "effect/reactivity";
import type { Promisable } from "type-fest";

import {
	type AuthProvider,
	AuthProviderRegistry,
} from "./auth/auth-provider.ts";
import {
	normalizeRoleLinks,
	resolveRoleLinks,
	RoleLinks,
} from "./auth/role-links.ts";
import { buildCustomRoutes } from "./build-custom-routes.ts";
import {
	buildNamespace,
	type NamespaceHandles,
	type NamespaceHandlesLambda,
} from "./build-namespace.ts";
import { resolveDataDir } from "./data-dir.ts";
import { fieldInternal } from "./field-builders/field-internal-key.ts";
import type {
	ImplementedNamespace,
	LoadedNamespace,
	OnLoadContext,
	WidenedImplementedNamespace,
} from "./implement-namespace.ts";
import {
	NamespaceRegistryService,
	type RegisteredNamespace,
} from "./namespace-registry.ts";
import { ReplicantStoreService } from "./replicant-store.ts";
import { config } from "./server-config.ts";
import {
	disableTelemetryRouteTracing,
	OtlpEnvironment,
} from "./server/browser-telemetry.ts";
import { logServerError } from "./server/log-server-error.ts";
import { makeNodeHttpServer, reportReady } from "./server/node-http-server.ts";
import { routes } from "./server/routes.ts";
import { OperatingSystemService } from "./services/operating-system/operating-system.ts";
import { DrizzleSqliteRepositories } from "./services/repository/drizzle-sqlite-repositories.ts";
import { JsonFileReplicantRepository } from "./services/repository/replicant/json-file-replicant-repository.ts";
import {
	type ReplicantRepository,
	ReplicantRepositoryService,
} from "./services/repository/replicant/replicant-repository.ts";
import { InMemoryTopicBroker } from "./services/topic-broker/in-memory-topic-broker.ts";
import { OtlpTelemetry } from "./telemetry.ts";

export type StorageOption =
	| ReplicantRepository
	| Effect.Effect<ReplicantRepository, never, never>;

export type LoadNamespaceOptions = {
	readonly storage?: StorageOption;
	readonly authProviders?: ReadonlyArray<AuthProvider>;
	readonly onReady?: (address: string) => void;
};

export class OnLoadError extends Schema.TaggedError<OnLoadError>()(
	"OnLoadError",
	{ namespace: NamespacePath, cause: Schema.Defect() },
) {
	override readonly message = `onLoad for namespace "${formatNamespacePath(this.namespace)}" failed`;
}

export class LifecycleHookError extends Schema.TaggedError<LifecycleHookError>()(
	"LifecycleHookError",
	{
		namespace: NamespacePath,
		hook: Schema.Literals([
			"beforeLoad",
			"afterLoad",
			"beforeListen",
			"afterListen",
		]),
		cause: Schema.Defect(),
	},
) {
	override readonly message = `${this.hook} for namespace "${formatNamespacePath(this.namespace)}" failed`;
}

export class ShutdownMessageError extends Schema.TaggedError<ShutdownMessageError>()(
	"ShutdownMessageError",
	{ cause: Schema.Defect() },
) {
	override readonly message = `Handling the shutdown message failed:${Formatter.format(this.cause)}`;
}

const isShutdownMessage = Schema.is(
	Schema.Tuple([Schema.Literal("shutdown"), Schema.Unknown]),
);

export class UnimplementedChild extends Schema.TaggedError<UnimplementedChild>()(
	"UnimplementedChild",
	{ namespace: Schema.String, child: Schema.String },
) {
	override readonly message = `Child "${this.child}" of namespace "${this.namespace}" is not implemented with its declared manifest`;
}

export class MissingFrontend extends Schema.TaggedError<MissingFrontend>()(
	"MissingFrontend",
	{ namespace: Schema.String },
) {
	override readonly message = `Namespace "${this.namespace}" declares pages but has no frontend`;
}

export class DuplicateSharedNamespace extends Schema.TaggedError<DuplicateSharedNamespace>()(
	"DuplicateSharedNamespace",
	{ namespace: Schema.String },
) {
	override readonly message = `Two different namespaces are shared under the name "${this.namespace}"`;
}

export class ConflictingSharedImplementations extends Schema.TaggedError<ConflictingSharedImplementations>()(
	"ConflictingSharedImplementations",
	{ namespace: Schema.String },
) {
	override readonly message = `Shared namespace "${this.namespace}" has more than one implementation`;
}

export class SharedNamespaceCaseClash extends Schema.TaggedError<SharedNamespaceCaseClash>()(
	"SharedNamespaceCaseClash",
	{ namespace: Schema.String, clash: Schema.String },
) {
	override readonly message = `Shared namespace "${this.namespace}" differs from "${this.clash}" only in case`;
}

// Catch a child implemented for another manifest of the same shape
const checkChildren = Effect.fn(function* ({
	manifest,
	impl,
}: WidenedImplementedNamespace) {
	for (const [child, declared] of Object.entries(manifest.children)) {
		if (impl?.children?.[child]?.manifest !== declared) {
			return yield* UnimplementedChild.make({
				namespace: manifest.namespace,
				child,
			});
		}
	}
});

const replicantRepository = (storage: StorageOption | undefined) => {
	if (typeof storage === "undefined") {
		return JsonFileReplicantRepository;
	}
	return Effect.isEffect(storage)
		? Layer.effect(ReplicantRepositoryService, storage)
		: Layer.succeed(ReplicantRepositoryService, storage);
};

/**
 * On startup, validate all computed fields against schema
 */
const validateComputedFields = (fields: RegisteredNamespace["fields"]) =>
	Effect.forEach(
		Object.values(fields.computed),
		(field) => field[fieldInternal].getEncodedNoAuth(),
		{ concurrency: "unbounded", discard: true },
	);

const prepareNamespace = Effect.fn("prepareNamespace")(function* <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
>(
	namespace: NamespacePath,
	implemented: ImplementedNamespace<S, CustomRoutes>,
	children: ApplyLambdaToObjectValues<NamespaceHandlesLambda, S["children"]>,
	dataDir: string,
) {
	const runHook = (
		hook: LifecycleHookError["hook"],
		run: () => Promisable<void>,
	) =>
		Effect.tryPromise({
			try: async () => run(),
			catch: (cause) => LifecycleHookError.make({ namespace, hook, cause }),
		}).pipe(
			Effect.withSpan(hook, {
				attributes: { namespace: formatNamespacePath(namespace) },
			}),
		);

	const beforeLoad = implemented.impl?.beforeLoad;
	if (typeof beforeLoad !== "undefined") {
		yield* runHook("beforeLoad", () =>
			beforeLoad({ dataDir, namespacePath: namespace }),
		);
	}
	const { fields, handles } = yield* buildNamespace(
		namespace,
		implemented,
		children,
	);
	const ctx: OnLoadContext<S> = {
		...handles.loaded,
		dataDir,
		namespacePath: namespace,
	};
	const afterLoad = implemented.impl?.afterLoad;
	const beforeUnload = implemented.impl?.beforeUnload;
	const runAfterLoad = Effect.gen(function* () {
		if (typeof afterLoad !== "undefined") {
			yield* runHook("afterLoad", () => afterLoad(ctx));
		}
		if (typeof beforeUnload !== "undefined") {
			yield* Effect.addFinalizer(() =>
				Effect.tryPromise(async () => beforeUnload(ctx)).pipe(
					Effect.catchTag("UnknownError", (error) =>
						Effect.logError(
							`beforeUnload for namespace "${formatNamespacePath(namespace)}" threw`,
							error,
						),
					),
				),
			);
		}
	});
	const beforeListen = implemented.impl?.beforeListen;
	const runBeforeListen =
		typeof beforeListen === "undefined"
			? Effect.void
			: runHook("beforeListen", () => beforeListen(ctx));
	const afterListen = implemented.impl?.afterListen;
	const runAfterListen = (address: string) =>
		typeof afterListen === "undefined"
			? Effect.void
			: runHook("afterListen", () => afterListen({ ...ctx, address }));
	const onLoad = implemented.impl?.onLoad;
	const runOnLoad =
		typeof onLoad === "undefined"
			? Effect.void
			: Effect.gen(function* () {
					const cleanup = yield* Effect.tryPromise({
						try: async () => onLoad(ctx),
						catch: (error) => OnLoadError.make({ namespace, cause: error }),
					});
					if (typeof cleanup === "function") {
						yield* Effect.addFinalizer(() =>
							Effect.tryPromise(async () => {
								await cleanup();
							}).pipe(
								Effect.catchTag("UnknownError", (error) =>
									Effect.logError(
										`onLoad cleanup for namespace "${formatNamespacePath(namespace)}" threw`,
										error,
									),
								),
							),
						);
					}
				}).pipe(
					Effect.withSpan("onLoad", {
						attributes: { namespace: formatNamespacePath(namespace) },
					}),
				);
	const registered: RegisteredNamespace = {
		frontend: implemented.impl?.frontend,
		customRoute: yield* buildCustomRoutes(implemented, ctx),
		fields,
	};
	const roleLinks = resolveRoleLinks(namespace, implemented.manifest);
	return {
		handles,
		prepared: {
			namespace,
			registered,
			runOnLoad,
			runAfterLoad,
			runBeforeListen,
			runAfterListen,
			roleLinks,
		},
	};
});

type PreparedNamespace = Effect.Success<
	ReturnType<typeof prepareNamespace>
>["prepared"];

interface PreparedTree<S extends WidestNamespaceFields> {
	readonly handles: NamespaceHandles<S>;
	readonly prepared: ReadonlyArray<PreparedNamespace>;
}

interface ImplementedNamespaceLambda extends HKT.TypeLambda {
	readonly type: ImplementedNamespace<
		InferNamespace<this["Target"]>["fields"],
		InferNamespace<this["Target"]>["customRoutes"]
	>;
}

interface PreparedTreeLambda extends HKT.TypeLambda {
	readonly type: PreparedTree<InferNamespace<this["Target"]>["fields"]>;
}

export const loadNamespaceEffect = Effect.fn(
	function* <
		S extends WidestNamespaceFields,
		CustomRoutes extends WidestCustomRoutes,
	>(
		root: ImplementedNamespace<S, CustomRoutes>,
		options?: LoadNamespaceOptions,
	) {
		const namespaces = new Set<WidenedImplementedNamespace>();
		const walk = (implemented: WidenedImplementedNamespace) => {
			if (namespaces.has(implemented)) {
				return;
			}
			for (const child of Object.values(implemented.impl?.children ?? {})) {
				walk(child);
			}
			namespaces.add(implemented);
		};
		walk(root);

		yield* Effect.forEach(namespaces, checkChildren, { discard: true });

		for (const { manifest, impl } of namespaces) {
			if (
				typeof impl?.frontend === "undefined" &&
				PageGroup.literals.some(
					(group) => Object.keys(manifest.page?.[group] ?? {}).length > 0,
				)
			) {
				return yield* MissingFrontend.make({ namespace: manifest.namespace });
			}
		}

		const sharedImplementations = new Map<
			string,
			WidenedImplementedNamespace
		>();
		for (const implemented of namespaces) {
			if (!implemented.manifest.shared) {
				continue;
			}
			const { namespace } = implemented.manifest;
			const existing = sharedImplementations.get(namespace);
			if (typeof existing === "undefined") {
				sharedImplementations.set(namespace, implemented);
				continue;
			}
			return yield* existing.manifest === implemented.manifest
				? ConflictingSharedImplementations.make({ namespace })
				: DuplicateSharedNamespace.make({ namespace });
		}
		const caseClash = findCaseClash(sharedImplementations.keys());
		if (Option.isSome(caseClash)) {
			return yield* SharedNamespaceCaseClash.make({
				namespace: caseClash.value.name,
				clash: caseClash.value.clash,
			});
		}

		const internalServices = yield* Layer.build(ReplicantStoreService.layer);
		const dataDir = yield* resolveDataDir();

		return yield* Effect.gen(function* () {
			const store = yield* ReplicantStoreService;
			const sharedHandles = new WeakMap<WidestNamespaceManifest, unknown>();

			const loadSharedTree = <
				TreeS extends WidestNamespaceFields,
				TreeCustomRoutes extends WidestCustomRoutes,
			>(
				implemented: ImplementedNamespace<TreeS, TreeCustomRoutes>,
			) =>
				Effect.gen(function* () {
					const existing = sharedHandles.get(implemented.manifest);
					if (typeof existing !== "undefined") {
						// Set to the map right below
						return {
							handles: existing as NamespaceHandles<TreeS>,
							prepared: [],
						};
					}
					const tree = yield* loadTree(
						implemented,
						sharedNamespacePath(implemented.manifest.namespace),
					);
					sharedHandles.set(implemented.manifest, tree.handles);
					return tree;
				});

			const loadTree = <
				TreeS extends WidestNamespaceFields,
				TreeCustomRoutes extends WidestCustomRoutes,
			>(
				implemented: ImplementedNamespace<TreeS, TreeCustomRoutes>,
				namespace: NamespacePath,
			): Effect.Effect<
				PreparedTree<TreeS>,
				Effect.Error<ReturnType<typeof prepareNamespace>>,
				Effect.Services<ReturnType<typeof prepareNamespace>>
			> =>
				Effect.gen(function* () {
					const children = yield* mapEffectValues<
						ImplementedNamespaceLambda,
						PreparedTreeLambda
					>()((child, key) =>
						child.manifest.shared
							? loadSharedTree(child)
							: loadTree(child, Array.append(namespace, key)),
					)(implemented.impl?.children);
					const { handles, prepared } = yield* prepareNamespace(
						namespace,
						implemented,
						mapValues<PreparedTreeLambda, NamespaceHandlesLambda>(
							(child) => child.handles,
						)(children),
						dataDir,
					);
					return {
						handles,
						prepared: [
							...Object.values(children).flatMap((child) => child.prepared),
							prepared,
						],
					};
				});

			const rootPath: NamespacePath = root.manifest.shared
				? sharedNamespacePath(root.manifest.namespace)
				: [root.manifest.namespace];
			const {
				handles: { loaded },
				prepared,
			} = yield* loadTree(root, rootPath);

			const registry = HashMap.fromIterable(
				prepared.map(({ namespace, registered }) => [namespace, registered]),
			);
			const roleLinks = normalizeRoleLinks(
				prepared.map(({ roleLinks }) => roleLinks),
			);

			yield* Effect.forEach(
				prepared,
				({ registered: { fields } }) => validateComputedFields(fields),
				{ concurrency: "unbounded", discard: true },
			);

			yield* Effect.forEach(
				prepared,
				({ runOnLoad, runAfterLoad }) =>
					Effect.gen(function* () {
						yield* runOnLoad;
						yield* runAfterLoad;
					}),
				{ discard: true },
			);

			const httpServer = yield* makeNodeHttpServer();
			const enableRequestLog = yield* config.enableRequestLog;
			const serve = HttpRouter.serve(routes, {
				disableLogger: !enableRequestLog,
				middleware: logServerError,
			});
			const ServerLive = reportReady(serve, (address) =>
				Effect.gen(function* () {
					options?.onReady?.(address);
					yield* Effect.forEach(
						prepared,
						({ runAfterListen }) => runAfterListen(address),
						{ discard: true },
					);
				}),
			).pipe(
				Layer.provide(Layer.succeed(NamespaceRegistryService, registry)),
				Layer.provide(Layer.succeed(RoleLinks, roleLinks)),
				Layer.provide(Layer.succeed(ReplicantStoreService, store)),
				Layer.provide(
					Layer.succeed(
						AuthProviderRegistry,
						// TODO: check duplicate names
						HashMap.fromIterable(
							(options?.authProviders ?? []).map((provider) => [
								provider.name,
								provider,
							]),
						),
					),
				),
				Layer.provide(httpServer),
				Layer.provide(
					Layer.merge(NodeCrypto.layerDigest, NodeCrypto.layerSecureRandom),
				),
				Layer.provide(Layer.succeed(UrlParams.CurrentRedactedNames, [/.*/])),
				Layer.provide(disableTelemetryRouteTracing),
				Layer.provide(Layer.succeed(OtlpEnvironment, ConfigProvider.fromEnv())),
			);
			const serverContext =
				yield* Effect.context<Layer.Services<typeof ServerLive>>();

			const shutdownMessage = Effect.gen(function* () {
				const processMessages = Stream.fromAsyncIterable(
					on(process, "message"),
					(cause) => ShutdownMessageError.make({ cause }),
				);
				yield* Stream.runDrain(
					processMessages.pipe(
						Stream.filter(isShutdownMessage),
						Stream.take(1),
					),
				);
				if (process.connected) {
					process.disconnect();
				}
				process.emit("SIGINT");
			});

			const start = Effect.gen(function* () {
				yield* Effect.forEach(
					prepared,
					({ runBeforeListen }) => runBeforeListen,
					{ discard: true },
				);
				return yield* Layer.launch(ServerLive);
			}).pipe(
				Effect.provide(serverContext),
				Effect.raceFirst(shutdownMessage),
				Effect.satisfiesServicesType<never>(),
			);

			return {
				replicant: loaded.replicant,
				computed: loaded.computed,
				topic: loaded.topic,
				rpc: loaded.rpc,
				children: loaded.children,
				logger: loaded.logger,
				start,
			};
		}).pipe(Effect.provide(internalServices));
	},
	Effect.tapCause((cause) =>
		Effect.failCause(cause).pipe(
			Effect.withSpan("loadNamespaceEffect"),
			Effect.exit,
		),
	),
);

export type LoadedRoot<S extends WidestNamespaceFields> = LoadedNamespace<S> & {
	readonly start: () => void;
};

export const loadNamespace = <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
>(
	root: ImplementedNamespace<S, CustomRoutes>,
	options?: LoadNamespaceOptions,
): Promise<LoadedRoot<S>> => {
	const runtime = ManagedRuntime.make(
		Layer.mergeAll(
			replicantRepository(options?.storage),
			InMemoryTopicBroker,
			DrizzleSqliteRepositories,
			Layer.effect(Scope.Scope, Effect.scope),
		).pipe(
			// Skip NODECG_ prefix for standard OTEL variables
			Layer.provideMerge(
				OtlpTelemetry.pipe(
					Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv())),
				),
			),
			Layer.provideMerge(
				Layer.merge(
					Logger.layer([Logger.consolePretty()]),
					Layer.effect(References.MinimumLogLevel, config.logLevel),
				),
			),
			Layer.provideMerge(
				ConfigProvider.layer(
					ConfigProvider.fromEnv().pipe(ConfigProvider.nested("NODECG")),
				),
			),
			Layer.provide(
				Layer.mergeAll(
					NodeCrypto.layerSecureRandom,
					OperatingSystemService.layer,
					Reactivity.layer,
				),
			),
			Layer.provideMerge(NodeServices.layer),
		),
	);
	return runtime
		.runPromise(
			loadNamespaceEffect(root, options).pipe(
				Effect.onError(() => runtime.disposeEffect),
			),
		)
		.then(({ replicant, computed, topic, rpc, children, logger, start }) => ({
			replicant,
			computed,
			topic,
			rpc,
			children,
			logger,
			start: () =>
				NodeRuntime.runMain(start, {
					teardown: (exit, onExit) =>
						void runtime
							.dispose()
							.finally(() =>
								onExit(
									Exit.isFailure(exit) && !Exit.hasInterrupts(exit) ? 1 : 0,
								),
							),
				}),
		}));
};
