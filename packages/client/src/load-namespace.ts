import type {
	CustomRouteManifest,
	InferNamespace,
	NamespaceManifest,
	FieldCodec,
	PageOptions,
	RpcFieldManifest,
	WidestCustomRoutes,
	WidestNamespaceFields,
	WidestNamespaceManifest,
	WidestPages,
	WidestRpcField,
} from "@nodecg/core";
import {
	customRoutePath,
	type FileSafeName,
	formatField,
	makeNamespaceLogger,
	type NamespaceLogger,
	NamespacePath,
	type PageGroup,
	pagePath,
	sharedNamespacePath,
	type Updater,
} from "@nodecg/internal";
import { diffSignedPatch } from "@nodecg/internal/occ";
import {
	type ApplyLambdaToObjectValues,
	mapEffectValues,
	mapValues,
	toError,
	zipPreviousSuccess,
} from "@nodecg/internal/utils";
import { effect } from "@preact/signals-core";
import {
	Array,
	Context,
	Effect,
	Fiber,
	FiberSet,
	type HKT,
	Layer,
	type LogLevel,
	ManagedRuntime,
	Match,
	Option,
	Path,
	Queue,
	Ref,
	Result,
	Schema,
	Scope,
	Stream,
	Tracer,
} from "effect";
import { FetchHttpClient, Url } from "effect/http";
import type { LiteralUnion, Promisable } from "type-fest";

import { adaptAuthClient, makeAuthClient } from "./auth-client.ts";
import { type FieldSource, fieldSource } from "./derive.ts";
import {
	type ComputedCell,
	FieldCellsService,
	type FieldFailure,
	type ReplicantCell,
	type TopicCell,
} from "./field-cells.ts";
import { Loadable } from "./loadable.ts";
import { minimumLogLevel } from "./log-level.ts";
import { otlpTelemetry } from "./otlp-telemetry.ts";
import {
	FieldSetError,
	FieldTransportService,
	FieldUnavailable,
	ReplicantWriteConflict,
	type FieldTransport,
} from "./services/field-transport/field-transport.ts";
import { httpFieldTransport } from "./services/field-transport/http-field-transport.ts";
import {
	type MessageChannel,
	MessageChannelService,
} from "./services/message-channel/message-channel.ts";
import { webSocketMessageChannel } from "./services/message-channel/websocket-message-channel.ts";

export type RetryPolicy = boolean | number;

const defaultResends = 9;

const subscribeCell = Effect.fn(function* <Decoded>(
	cell: ReplicantCell<Decoded> | ComputedCell<Decoded> | TopicCell<Decoded>,
	{ skipInitial }: { readonly skipInitial: boolean },
) {
	const queue = yield* Queue.make<Result.Result<Decoded, FieldFailure>>();
	yield* Effect.acquireRelease(
		Effect.sync(() => {
			let initial = true;
			return effect(() => {
				Match.value(cell.signal.value).pipe(
					Match.tag("Ready", ({ value }) => {
						if (!(skipInitial && initial)) {
							Queue.offerUnsafe(queue, Result.succeed(value.decoded));
						}
					}),
					Match.tag("Failure", ({ error }) => {
						Queue.offerUnsafe(queue, Result.fail(error));
					}),
					Match.tag("Cold", () => {}),
					Match.tag("Pending", () => {}),
					Match.exhaustive,
				);

				initial = false;
			});
		}),
		(dispose) => Effect.sync(dispose),
	);
	return Stream.fromQueue(queue);
});

const implementReplicant = Effect.fn("implementReplicant")(function* <Decoded>(
	namespace: NamespacePath,
	name: string,
	manifest: FieldCodec<Decoded>,
) {
	const transport = yield* FieldTransportService;
	const cells = yield* FieldCellsService;
	const cell = yield* cells.replicant(namespace, name, manifest);

	const fetchEncoded = () => transport.getReplicant(namespace, name);
	const fetchDecoded = Effect.fn(function* () {
		const encoded = yield* fetchEncoded();
		return yield* Effect.fromResult(manifest.decode(encoded)).pipe(
			Effect.mapError((error) =>
				FieldUnavailable.make({
					namespace,
					name,
					detail: `value did not decode: ${error.cause.message}`,
				}),
			),
		);
	});

	const get = Effect.fn("get")(function* () {
		return yield* Loadable.$match(cell.peek(), {
			Ready: ({ value }) => Effect.succeed(value.decoded),
			Failure: ({ error }) => Effect.fail(error),
			Cold: fetchDecoded,
			Pending: fetchDecoded,
		});
	});

	const readBase = Effect.fn(function* () {
		return yield* Loadable.$match(cell.peek(), {
			Ready: ({ value }) => Effect.succeed(value.encoded),
			Failure: ({ error }) => Effect.fail(error),
			Cold: fetchEncoded,
			Pending: fetchEncoded,
		});
	});

	const set = Effect.fn("set")(function* (value: Decoded) {
		const encoded = yield* Effect.fromResult(manifest.encode(value));
		yield* transport
			.updateReplicant(namespace, name, [
				{ op: "replace", path: "", value: encoded },
			])
			.pipe(
				// A whole-document replace carries no precondition, so it cannot conflict
				Effect.catchTag("RevisionConflict", Effect.die),
			);
	});

	const send = Effect.fn(function* (
		updater: Updater<Decoded>,
		base: Schema.Json,
	) {
		const current = yield* Effect.fromResult(manifest.mutableDecode(base));
		const next = yield* Effect.try({
			try: () => {
				const result = updater(current);
				if (typeof result === "undefined") {
					return current;
				}
				return result;
			},
			catch: (error) =>
				FieldSetError.make({ namespace, name, cause: toError(error) }),
		});
		const encoded = yield* Effect.fromResult(manifest.encode(next));
		const patch = yield* Effect.fromResult(diffSignedPatch(base, encoded)).pipe(
			Effect.mapError(
				(failure) =>
					new Error(
						`Diffing ${formatField(namespace, name)} produced an unusable patch: ${failure._tag}`,
					),
			),
			Effect.orDie,
		);
		if (!Array.isReadonlyArrayNonEmpty(patch)) {
			return;
		}
		yield* transport.updateReplicant(namespace, name, patch);
	});

	const update = Effect.fn("update")(function* (
		updater: Updater<Decoded>,
		options?: { readonly retry?: RetryPolicy },
	) {
		const retry = options?.retry ?? true;
		const resends =
			typeof retry === "boolean" ? (retry ? defaultResends : 0) : retry;
		const base = yield* Ref.make(yield* readBase());
		yield* Ref.get(base).pipe(
			Effect.flatMap((current) => send(updater, current)),
			Effect.tapErrorTag("RevisionConflict", (conflict) =>
				Ref.set(base, conflict.value),
			),
			Effect.retry({
				while: (error) => error._tag === "RevisionConflict",
				times: resends,
			}),
			Effect.catchTag("RevisionConflict", (conflict) =>
				Effect.gen(function* () {
					return yield* new ReplicantWriteConflict<Decoded>({
						namespace,
						name,
						current: yield* Effect.fromResult(manifest.decode(conflict.value)),
						revision: conflict.revision,
					});
				}),
			),
		);
	});

	const subscribe = () => subscribeCell(cell, { skipInitial: false });

	return { get, set, update, subscribe, [fieldSource]: cell.signal };
});

interface EffectToPromiseLambda extends HKT.TypeLambda {
	type: this["Target"] extends (
		...args: infer Args
	) => Effect.Effect<infer A, any, any>
		? (...args: Args) => Promise<A>
		: this["Target"] extends Effect.Effect<infer A, any, any>
			? Promise<A>
			: never;
}

type ApplyLambdaToObject<T, M extends { [K in keyof T]: HKT.TypeLambda }> = {
	[K in keyof T]: HKT.Kind<M[K], unknown, never, never, T[K]>;
};

type Subscribe<A, E> = (
	callback: (value: A, oldValue: A | undefined) => Promisable<void>,
	onError?: (error: E) => void,
) => () => void;

type SubscribeTopic<A, E> = (
	callback: (value: A) => Promisable<void>,
	onError?: (error: E) => void,
) => () => void;

interface StreamToSubscribeLambda extends HKT.TypeLambda {
	type: this["Target"] extends () => Effect.Effect<
		Stream.Stream<Result.Result<infer A, infer E>, never, any>,
		any,
		any
	>
		? Subscribe<A, E>
		: never;
}

interface StreamToSubscribeTopicLambda extends HKT.TypeLambda {
	type: this["Target"] extends () => Effect.Effect<
		Stream.Stream<Result.Result<infer A, infer E>, never, any>,
		any,
		any
	>
		? SubscribeTopic<A, E>
		: never;
}

type ReplicantFieldEffect<Decoded> = Effect.Success<
	ReturnType<typeof implementReplicant<Decoded>>
>;
export type ReplicantField<Decoded> = ApplyLambdaToObject<
	Omit<ReplicantFieldEffect<Decoded>, typeof fieldSource>,
	{
		get: EffectToPromiseLambda;
		set: EffectToPromiseLambda;
		update: EffectToPromiseLambda;
		subscribe: StreamToSubscribeLambda;
	}
> &
	FieldSource<Decoded>;

const implementComputed = Effect.fn("implementComputed")(function* <Decoded>(
	namespace: NamespacePath,
	name: string,
	manifest: FieldCodec<Decoded>,
) {
	const transport = yield* FieldTransportService;
	const cells = yield* FieldCellsService;
	const cell = cells.computed(namespace, name, manifest);

	const fetchCurrent = Effect.fn(function* () {
		const encoded = yield* transport.getComputed(namespace, name);
		return yield* Effect.fromResult(manifest.decode(encoded)).pipe(
			Effect.mapError((error) =>
				FieldUnavailable.make({
					namespace,
					name,
					detail: `value did not decode: ${error.cause.message}`,
				}),
			),
		);
	});

	const get = Effect.fn("get")(function* () {
		return yield* Loadable.$match(cell.peek(), {
			Ready: ({ value }) => Effect.succeed(value.decoded),
			Failure: ({ error }) => Effect.fail(error),
			Cold: fetchCurrent,
			Pending: fetchCurrent,
		});
	});

	const subscribe = () => subscribeCell(cell, { skipInitial: false });

	return { get, subscribe, [fieldSource]: cell.signal };
});

type ComputedFieldEffect<Decoded> = Effect.Success<
	ReturnType<typeof implementComputed<Decoded>>
>;
export type ComputedField<Decoded> = ApplyLambdaToObject<
	Omit<ComputedFieldEffect<Decoded>, typeof fieldSource>,
	{
		get: EffectToPromiseLambda;
		subscribe: StreamToSubscribeLambda;
	}
> &
	FieldSource<Decoded>;

const implementTopic = Effect.fn("implementTopic")(function* <Decoded>(
	namespace: NamespacePath,
	name: string,
	manifest: FieldCodec<Decoded>,
) {
	const transport = yield* FieldTransportService;
	const cells = yield* FieldCellsService;
	const cell = cells.topic(namespace, name, manifest);

	const publish = Effect.fn("publish")(function* (value: Decoded) {
		const encoded = yield* Effect.fromResult(manifest.encode(value));
		yield* transport.publishTopic(namespace, name, encoded);
	});

	const subscribe = () => subscribeCell(cell, { skipInitial: true });

	return { publish, subscribe };
});

type TopicFieldEffect<Decoded> = Effect.Success<
	ReturnType<typeof implementTopic<Decoded>>
>;
export type TopicField<Decoded> = ApplyLambdaToObject<
	TopicFieldEffect<Decoded>,
	{
		publish: EffectToPromiseLambda;
		subscribe: StreamToSubscribeTopicLambda;
	}
>;

const implementRpc = Effect.fn("implementRpc")(function* <Request, Response>(
	namespace: NamespacePath,
	name: string,
	manifest: RpcFieldManifest<Request, Response>,
) {
	const transport = yield* FieldTransportService;

	const call = Effect.fn("call")(function* (request: Request) {
		const encoded = yield* Effect.fromResult(manifest.request.encode(request));
		const response = yield* transport.callRpc(namespace, name, encoded);
		return yield* Effect.fromResult(manifest.response.decode(response));
	});

	return { call };
});

type RpcFieldEffect<Request, Response> = Effect.Success<
	ReturnType<typeof implementRpc<Request, Response>>
>;
export type RpcField<Request, Response> = ApplyLambdaToObject<
	RpcFieldEffect<Request, Response>,
	{
		call: EffectToPromiseLambda;
	}
>;

const prependBaseUrl = Effect.fnUntraced(function* (
	base: Option.Option<URL>,
	path: string,
) {
	const urlPath = yield* Path.Path;
	return Option.match(base, {
		onNone: () => path,
		onSome: (url) =>
			Url.setPathname(url, urlPath.join(url.pathname, path)).href,
	});
});

const implementCustomRoute = Effect.fnUntraced(function* (
	base: Option.Option<URL>,
	namespace: NamespacePath,
	name: string,
) {
	const routePath = yield* customRoutePath(namespace, name);
	return { url: yield* prependBaseUrl(base, routePath) };
});

export type CustomRoute = Effect.Success<
	ReturnType<typeof implementCustomRoute>
>;

const implementPage = Effect.fnUntraced(function* (
	base: Option.Option<URL>,
	namespace: NamespacePath,
	group: PageGroup,
	name: FileSafeName,
) {
	const path = yield* pagePath(namespace, group, name);
	return { url: yield* prependBaseUrl(base, path) };
});

export type Page = Effect.Success<ReturnType<typeof implementPage>>;

interface PageOptionsLambda extends HKT.TypeLambda {
	readonly type: PageOptions;
}

interface PageLambda extends HKT.TypeLambda {
	readonly type: Page;
}

interface CustomRouteManifestLambda extends HKT.TypeLambda {
	readonly type: {
		readonly [M in keyof this["Target"]]: CustomRouteManifest;
	};
}

interface CustomRouteLambda extends HKT.TypeLambda {
	readonly type: CustomRoute;
}

interface FieldCodecLambda extends HKT.TypeLambda {
	readonly type: FieldCodec<this["Target"]>;
}

interface ReplicantFieldEffectLambda extends HKT.TypeLambda {
	readonly type: ReplicantFieldEffect<this["Target"]>;
}

interface ReplicantFieldPromiseLambda extends HKT.TypeLambda {
	readonly type: ReplicantField<this["Target"]>;
}

interface ComputedFieldEffectLambda extends HKT.TypeLambda {
	readonly type: ComputedFieldEffect<this["Target"]>;
}

interface ComputedFieldPromiseLambda extends HKT.TypeLambda {
	readonly type: ComputedField<this["Target"]>;
}

interface TopicFieldEffectLambda extends HKT.TypeLambda {
	readonly type: TopicFieldEffect<this["Target"]>;
}

interface TopicFieldPromiseLambda extends HKT.TypeLambda {
	readonly type: TopicField<this["Target"]>;
}

interface RpcFieldManifestLambda extends HKT.TypeLambda {
	readonly Target: WidestRpcField;
	readonly type: RpcFieldManifest<
		this["Target"]["request"],
		this["Target"]["response"]
	>;
}

interface RpcFieldEffectLambda extends HKT.TypeLambda {
	readonly Target: WidestRpcField;
	readonly type: RpcFieldEffect<
		this["Target"]["request"],
		this["Target"]["response"]
	>;
}

interface RpcFieldPromiseLambda extends HKT.TypeLambda {
	readonly Target: WidestRpcField;
	readonly type: RpcField<
		this["Target"]["request"],
		this["Target"]["response"]
	>;
}

class ReportedError extends Schema.TaggedError<ReportedError>()(
	"ReportedError",
	{ cause: Schema.Defect() },
) {
	override readonly message = String(this.cause);
}

const buildFields = <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
>(
	manifest: NamespaceManifest<string, S, string, CustomRoutes, Pages>,
	namespace: NamespacePath,
	baseUrl: string | undefined,
) =>
	Layer.build(Layer.merge(FieldCellsService.layer, Path.layer)).pipe(
		Effect.flatMap((context) =>
			Effect.gen(function* () {
				const base = baseUrl
					? Option.some(yield* Effect.fromResult(Url.fromString(baseUrl)))
					: Option.none();
				const replicant = yield* mapEffectValues<
					FieldCodecLambda,
					ReplicantFieldEffectLambda
				>()((codec, name) => implementReplicant(namespace, name, codec))(
					manifest.replicant,
				);
				const computed = yield* mapEffectValues<
					FieldCodecLambda,
					ComputedFieldEffectLambda
				>()((codec, name) => implementComputed(namespace, name, codec))(
					manifest.computed,
				);
				const topic = yield* mapEffectValues<
					FieldCodecLambda,
					TopicFieldEffectLambda
				>()((codec, name) => implementTopic(namespace, name, codec))(
					manifest.topic,
				);
				const rpc = yield* mapEffectValues<
					RpcFieldManifestLambda,
					RpcFieldEffectLambda
				>()((codec, name) => implementRpc(namespace, name, codec))(
					manifest.rpc,
				);
				const customRoute = yield* mapEffectValues<
					CustomRouteManifestLambda,
					CustomRouteLambda
				>()((_, name) => implementCustomRoute(base, namespace, name))(
					manifest.customRoute,
				);
				const page = {
					dashboard: yield* mapEffectValues<PageOptionsLambda, PageLambda>()(
						(_, name) => implementPage(base, namespace, "dashboard", name),
					)(manifest.page?.dashboard),
					graphics: yield* mapEffectValues<PageOptionsLambda, PageLambda>()(
						(_, name) => implementPage(base, namespace, "graphics", name),
					)(manifest.page?.graphics),
				} satisfies Record<PageGroup, unknown>;
				return {
					namespace: manifest.namespace,
					replicant,
					computed,
					topic,
					rpc,
					customRoute,
					page,
				};
			}).pipe(Effect.provide(context)),
		),
	);

export type TreeManifest<
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
> = NamespaceManifest<string, S, string, CustomRoutes, Pages> & {
	readonly children: ApplyLambdaToObjectValues<
		TreeManifestLambda,
		S["children"]
	>;
};

interface TreeManifestLambda extends HKT.TypeLambda {
	readonly type: TreeManifest<
		InferNamespace<this["Target"]>["fields"],
		InferNamespace<this["Target"]>["customRoutes"],
		InferNamespace<this["Target"]>["pages"]
	>;
}

type BuiltFields<
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
> = Effect.Success<ReturnType<typeof buildFields<S, CustomRoutes, Pages>>>;

type BuiltNamespace<
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
> = BuiltFields<S, CustomRoutes, Pages> & {
	readonly children: ApplyLambdaToObjectValues<
		BuiltNamespaceLambda,
		S["children"]
	>;
};

interface NamespaceHandles<
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
> {
	readonly built: BuiltNamespace<S, CustomRoutes, Pages>;
	readonly loaded: LoadedNamespace<S, CustomRoutes, Pages>;
}

interface NamespaceHandlesLambda extends HKT.TypeLambda {
	readonly type: NamespaceHandles<
		InferNamespace<this["Target"]>["fields"],
		InferNamespace<this["Target"]>["customRoutes"],
		InferNamespace<this["Target"]>["pages"]
	>;
}

interface BuiltNamespaceLambda extends HKT.TypeLambda {
	readonly type: BuiltNamespace<
		InferNamespace<this["Target"]>["fields"],
		InferNamespace<this["Target"]>["customRoutes"],
		InferNamespace<this["Target"]>["pages"]
	>;
}

interface LoadedNamespaceLambda extends HKT.TypeLambda {
	readonly type: LoadedNamespace<
		InferNamespace<this["Target"]>["fields"],
		InferNamespace<this["Target"]>["customRoutes"],
		InferNamespace<this["Target"]>["pages"]
	>;
}

export class InvalidNamespacePath extends Schema.TaggedError<InvalidNamespacePath>()(
	"InvalidNamespacePath",
	{ namespacePath: Schema.Array(Schema.String) },
) {
	override readonly message = `${JSON.stringify(this.namespacePath)} is not a namespace path`;
}

const decodeNamespacePath = Schema.decodeEffect(NamespacePath);

const loadTree = Effect.fn("loadNamespace")(function* <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
>(
	manifest: TreeManifest<S, CustomRoutes, Pages>,
	baseUrl: string | undefined,
	namespacePath: NamespacePath | undefined,
) {
	const services = yield* Effect.context<never>().pipe(
		Effect.map(Context.omit(Tracer.ParentSpan)),
	);
	const runSubscription = yield* FiberSet.makeRuntime().pipe(
		Effect.updateContext<Scope.Scope, Scope.Scope>(
			Context.omit(Tracer.ParentSpan),
		),
	);
	const sharedHandles = new WeakMap<WidestNamespaceManifest, unknown>();

	const buildShared = <
		TreeS extends WidestNamespaceFields,
		TreeCustomRoutes extends WidestCustomRoutes,
		TreePages extends WidestPages,
	>(
		manifest: TreeManifest<TreeS, TreeCustomRoutes, TreePages>,
	) =>
		Effect.gen(function* () {
			const existing = sharedHandles.get(manifest);
			if (typeof existing !== "undefined") {
				// Set to the map right below
				return existing as NamespaceHandles<TreeS, TreeCustomRoutes, TreePages>;
			}
			const handles = yield* build(
				manifest,
				sharedNamespacePath(manifest.namespace),
			);
			sharedHandles.set(manifest, handles);
			return handles;
		});

	const build = <
		TreeS extends WidestNamespaceFields,
		TreeCustomRoutes extends WidestCustomRoutes,
		TreePages extends WidestPages,
	>(
		manifest: TreeManifest<TreeS, TreeCustomRoutes, TreePages>,
		namespace: NamespacePath,
	): Effect.Effect<
		NamespaceHandles<TreeS, TreeCustomRoutes, TreePages>,
		Effect.Error<ReturnType<typeof buildFields>>,
		Effect.Services<ReturnType<typeof buildFields>>
	> =>
		Effect.gen(function* () {
			const children = yield* mapEffectValues<
				TreeManifestLambda,
				NamespaceHandlesLambda
			>()((child, key) =>
				child.shared
					? buildShared(child)
					: build(child, Array.append(namespace, key)),
			)<TreeS["children"]>(manifest.children);
			const fields = yield* buildFields(manifest, namespace, baseUrl);
			return {
				built: {
					...fields,
					children: mapValues<NamespaceHandlesLambda, BuiltNamespaceLambda>(
						(child) => child.built,
					)(children),
				},
				loaded: adaptNamespace(
					services,
					runSubscription,
					namespace,
					fields,
					mapValues<NamespaceHandlesLambda, LoadedNamespaceLambda>(
						(child) => child.loaded,
					)(children),
				),
			};
		});

	const root = yield* build(
		manifest,
		typeof namespacePath === "undefined"
			? manifest.shared
				? sharedNamespacePath(manifest.namespace)
				: [manifest.namespace]
			: yield* decodeNamespacePath(namespacePath).pipe(
					Effect.catchTag("SchemaError", () =>
						Effect.fail(InvalidNamespacePath.make({ namespacePath })),
					),
				),
	);
	const auth = yield* makeAuthClient(baseUrl);
	return { root, auth };
});

export const loadNamespaceEffect = Effect.fnUntraced(function* <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
>(
	manifest: TreeManifest<S, CustomRoutes, Pages>,
	options?: {
		readonly baseUrl?: string;
		readonly namespacePath?: NamespacePath;
	},
) {
	const telemetry = yield* Layer.build(otlpTelemetry(options?.baseUrl));
	const {
		root: { built },
		auth,
	} = yield* loadTree(manifest, options?.baseUrl, options?.namespacePath).pipe(
		Effect.provide(telemetry),
	);
	return {
		namespace: built.namespace,
		replicant: built.replicant,
		computed: built.computed,
		topic: built.topic,
		rpc: built.rpc,
		customRoute: built.customRoute,
		page: built.page,
		children: built.children,
		auth,
	};
});

const adaptNamespace = <
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
>(
	services: Context.Context<never>,
	runSubscription: (subscription: Effect.Effect<void>) => Fiber.Fiber<void>,
	namespace: NamespacePath,
	fields: BuiltFields<S, CustomRoutes, Pages>,
	children: LoadedNamespace<S, CustomRoutes, Pages>["children"],
) => {
	const runPromise = Effect.runPromiseWith(services);
	const runFork = Effect.runForkWith(services);

	const subscribeEffectToPromise =
		<Decoded>(
			subscribe: () => Effect.Effect<
				Stream.Stream<Result.Result<Decoded, FieldFailure>>,
				never,
				Scope.Scope
			>,
			name: string,
		) =>
		(
			callback: (value: Decoded) => Promisable<void>,
			onError?: (error: FieldFailure) => void,
		) => {
			const fiber = runSubscription(
				subscribe().pipe(
					Effect.flatMap(
						Stream.runForEach((element) =>
							element.pipe(
								Result.match({
									onSuccess: (value) =>
										Effect.tryPromise(async () => callback(value)),
									onFailure: (error) =>
										Effect.logError(
											`Subscription to ${formatField(namespace, name)} failed`,
											error,
										).pipe(Effect.andThen(Effect.try(() => onError?.(error)))),
								}),
								Effect.catchTag("UnknownError", (error) =>
									Effect.logError(
										`Subscription handler for ${formatField(namespace, name)} threw`,
										error,
									),
								),
							),
						),
					),
					Effect.scoped,
				),
			);
			return () => {
				runFork(Fiber.interrupt(fiber));
			};
		};

	const replicant = mapValues<
		ReplicantFieldEffectLambda,
		ReplicantFieldPromiseLambda
	>((field, name) => ({
		get: () => runPromise(field.get()),
		set: (value) => runPromise(field.set(value)),
		update: (fn, options) => runPromise(field.update(fn, options)),
		subscribe: (callback, onError) =>
			subscribeEffectToPromise(
				() => field.subscribe().pipe(Effect.map(zipPreviousSuccess)),
				name,
			)(
				([oldValue, value]) => callback(value, Option.getOrUndefined(oldValue)),
				onError,
			),
		[fieldSource]: field[fieldSource],
	}))(fields.replicant);

	const computed = mapValues<
		ComputedFieldEffectLambda,
		ComputedFieldPromiseLambda
	>((field, name) => ({
		get: () => runPromise(field.get()),
		subscribe: (callback, onError) =>
			subscribeEffectToPromise(
				() => field.subscribe().pipe(Effect.map(zipPreviousSuccess)),
				name,
			)(
				([oldValue, value]) => callback(value, Option.getOrUndefined(oldValue)),
				onError,
			),
		[fieldSource]: field[fieldSource],
	}))(fields.computed);

	const topic = mapValues<TopicFieldEffectLambda, TopicFieldPromiseLambda>(
		(field, name) => ({
			publish: (value) => runPromise(field.publish(value)),
			subscribe: subscribeEffectToPromise(field.subscribe, name),
		}),
	)(fields.topic);

	const rpc = mapValues<RpcFieldEffectLambda, RpcFieldPromiseLambda>(
		(field) => ({
			call: (request) => runPromise(field.call(request)),
		}),
	)(fields.rpc);

	return {
		replicant,
		computed,
		topic,
		rpc,
		customRoute: fields.customRoute,
		page: fields.page,
		children,
		logger: makeNamespaceLogger(services, namespace),
	};
};

export interface LoadedNamespace<
	S extends WidestNamespaceFields = WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes = WidestCustomRoutes,
	Pages extends WidestPages = WidestPages,
> {
	readonly replicant: {
		readonly [K in keyof S["replicant"] & string]: ReplicantField<
			S["replicant"][K]
		>;
	};
	readonly computed: {
		readonly [K in keyof S["computed"] & string]: ComputedField<
			S["computed"][K]
		>;
	};
	readonly topic: {
		readonly [K in keyof S["topic"] & string]: TopicField<S["topic"][K]>;
	};
	readonly rpc: {
		readonly [K in keyof S["rpc"] & string]: RpcField<
			S["rpc"][K]["request"],
			S["rpc"][K]["response"]
		>;
	};
	readonly customRoute: {
		readonly [R in keyof CustomRoutes & string]: CustomRoute;
	};
	readonly page: {
		readonly [G in PageGroup]: {
			readonly [Name in keyof NonNullable<Pages[G]> & string]: Page;
		};
	};
	readonly children: {
		readonly [K in keyof S["children"] & string]: LoadedNamespace<
			InferNamespace<S["children"][K]>["fields"],
			InferNamespace<S["children"][K]>["customRoutes"],
			InferNamespace<S["children"][K]>["pages"]
		>;
	};
	readonly logger: NamespaceLogger;
}

export type LoadedRoot<
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
> = LoadedNamespace<S, CustomRoutes, Pages> & {
	readonly auth: ReturnType<typeof adaptAuthClient>;
	readonly reportError: (error: unknown) => void;
	readonly dispose: () => void;
};

/**
 * Client-side entrypoint loading a namespace and its children over one connection
 */
export async function loadNamespace<
	S extends WidestNamespaceFields,
	CustomRoutes extends WidestCustomRoutes,
	Pages extends WidestPages,
>(
	manifest: TreeManifest<S, CustomRoutes, Pages>,
	options?: {
		baseUrl?: string;
		namespacePath?: NamespacePath;
		logLevel?: LiteralUnion<Lowercase<LogLevel.LogLevel>, string>;
		fieldTransport?:
			| (() => FieldTransport)
			| Effect.Effect<FieldTransport, never, never>;
		messageChannel?:
			| (() => MessageChannel)
			| Effect.Effect<MessageChannel, never, never>;
	},
): Promise<LoadedRoot<S, CustomRoutes, Pages>> {
	const baseUrl = options?.baseUrl;
	const fieldTransport = options?.fieldTransport;
	const messageChannel = options?.messageChannel;

	const transportLayer = fieldTransport
		? Effect.isEffect(fieldTransport)
			? Layer.effect(FieldTransportService, fieldTransport)
			: Layer.sync(FieldTransportService, fieldTransport)
		: httpFieldTransport(baseUrl);

	const messageChannelLayer = messageChannel
		? Effect.isEffect(messageChannel)
			? Layer.effect(MessageChannelService, messageChannel)
			: Layer.sync(MessageChannelService, messageChannel)
		: webSocketMessageChannel(baseUrl);

	const runtime = ManagedRuntime.make(
		Layer.mergeAll(
			transportLayer,
			messageChannelLayer,
			FetchHttpClient.layer,
			otlpTelemetry(baseUrl),
		).pipe(
			Layer.provide(Path.layer),
			Layer.provideMerge(minimumLogLevel(options?.logLevel)),
		),
	);

	const { root, auth } = await runtime.runPromise(
		loadTree(manifest, baseUrl, options?.namespacePath).pipe(
			Scope.provide(runtime.scope),
			Effect.onError(() => runtime.disposeEffect),
		),
	);
	const {
		replicant,
		computed,
		topic,
		rpc,
		customRoute,
		page,
		children,
		logger,
	} = root.loaded;

	return {
		replicant,
		computed,
		topic,
		rpc,
		customRoute,
		page,
		children,
		logger,
		auth: adaptAuthClient(runtime, Effect.succeed(auth)),
		reportError: (error) => {
			runtime.runFork(
				ReportedError.make({ cause: error }).pipe(
					Effect.withSpan("reportError"),
					Effect.exit,
				),
			);
		},
		dispose: runtime.dispose,
	};
}
