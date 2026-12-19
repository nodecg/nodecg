import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
	DrizzleSqliteRepositories,
	InMemoryTopicBroker,
	JsonFileReplicantRepository,
	loadNamespaceEffect,
	OperatingSystemService,
} from "@nodecg/server";
import { Config, ConfigProvider, Effect, Layer, Tracer } from "effect";
import { Reactivity } from "effect/reactivity";

import {
	collector,
	telemetry,
	tracer,
} from "../../namespaces/telemetry/namespace.ts";
import { reportReady } from "../report-ready.ts";

const endpoint = await Effect.runPromise(
	Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"),
);
collector.listen(Number(new URL(endpoint).port));

NodeRuntime.runMain(
	Effect.gen(function* () {
		const root = yield* loadNamespaceEffect(telemetry, {
			onReady: reportReady,
		});
		return yield* root.start;
	}).pipe(
		Effect.scoped,
		Effect.provide(
			Layer.mergeAll(
				JsonFileReplicantRepository,
				InMemoryTopicBroker,
				DrizzleSqliteRepositories,
				Layer.succeed(Tracer.Tracer, tracer),
			).pipe(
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
		),
	),
);
