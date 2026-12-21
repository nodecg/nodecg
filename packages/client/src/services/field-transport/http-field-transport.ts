import { InternalApi, type NamespacePath } from "@nodecg/internal";
import type { Patch } from "@nodecg/internal/occ";
import { toError } from "@nodecg/internal/utils";
import { Effect, Layer, Match, type Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import {
	RpcCallError,
	FieldGetError,
	FieldNotFound,
	FieldPermissionDenied,
	FieldSetError,
	FieldTransportService,
	FieldUnavailable,
	TopicPublishError,
} from "../field-transport/field-transport.ts";

export const httpFieldTransport = (baseUrl?: string) =>
	Layer.effect(
		FieldTransportService,
		Effect.gen(function* () {
			const client = yield* HttpApiClient.make(InternalApi, { baseUrl });

			const getReplicant = Effect.fn("FieldTransport.getReplicant")(function* (
				namespace: NamespacePath,
				name: string,
			) {
				return yield* client.Field.replicantGet({
					params: { namespace, fieldName: name },
				}).pipe(
					Effect.mapError((error) =>
						Match.value(error).pipe(
							Match.tag("NotFound", () =>
								FieldNotFound.make({ namespace, name }),
							),
							Match.tag("Forbidden", () =>
								FieldPermissionDenied.make({ namespace, name }),
							),
							Match.orElse((cause) =>
								FieldGetError.make({ namespace, name, cause }),
							),
						),
					),
				);
			});

			const getComputed = Effect.fn("FieldTransport.getComputed")(function* (
				namespace: NamespacePath,
				name: string,
			) {
				return yield* client.Field.computedGet({
					params: { namespace, fieldName: name },
				}).pipe(
					Effect.mapError((error) =>
						Match.value(error).pipe(
							Match.tag("NotFound", () =>
								FieldNotFound.make({ namespace, name }),
							),
							Match.tag("Forbidden", () =>
								FieldPermissionDenied.make({ namespace, name }),
							),
							Match.tag("FieldUnavailable", ({ message }) =>
								FieldUnavailable.make({ namespace, name, detail: message }),
							),
							Match.orElse((cause) =>
								FieldGetError.make({ namespace, name, cause }),
							),
						),
					),
				);
			});

			const updateReplicant = Effect.fn("FieldTransport.updateReplicant")(
				function* (namespace: NamespacePath, name: string, patch: Patch) {
					yield* client.Field.replicantUpdate({
						params: { namespace, fieldName: name },
						payload: patch,
					}).pipe(
						Effect.mapError((error) =>
							Match.value(error).pipe(
								Match.tag(
									"NotFound",
									() => new FieldNotFound({ namespace, name }),
								),
								Match.tag(
									"Forbidden",
									() => new FieldPermissionDenied({ namespace, name }),
								),
								Match.tag("RevisionConflict", (conflict) => conflict),
								Match.orElse(
									(e) =>
										new FieldSetError({ namespace, name, cause: toError(e) }),
								),
							),
						),
					);
				},
			);

			const publishTopic = Effect.fn("FieldTransport.publishTopic")(function* (
				namespace: NamespacePath,
				name: string,
				value: Schema.Json,
			) {
				yield* client.Field.topicPublish({
					params: { namespace, fieldName: name },
					payload: value,
				}).pipe(
					Effect.mapError((error) =>
						Match.value(error).pipe(
							Match.tag(
								"NotFound",
								() => new FieldNotFound({ namespace, name }),
							),
							Match.tag(
								"Forbidden",
								() => new FieldPermissionDenied({ namespace, name }),
							),
							Match.orElse(
								(e) =>
									new TopicPublishError({
										namespace,
										name,
										cause: toError(e),
									}),
							),
						),
					),
				);
			});

			const callRpc = Effect.fn("FieldTransport.callRpc")(function* (
				namespace: NamespacePath,
				name: string,
				request: Schema.Json,
			) {
				return yield* client.Field.rpcCall({
					params: { namespace, fieldName: name },
					payload: request,
				}).pipe(
					Effect.mapError((error) =>
						Match.value(error).pipe(
							Match.tag(
								"NotFound",
								() => new FieldNotFound({ namespace, name }),
							),
							Match.tag(
								"Forbidden",
								() => new FieldPermissionDenied({ namespace, name }),
							),
							Match.orElse(
								(e) => new RpcCallError({ namespace, name, cause: toError(e) }),
							),
						),
					),
				);
			});

			return {
				getReplicant,
				getComputed,
				updateReplicant,
				publishTopic,
				callRpc,
			};
		}),
	).pipe(Layer.provide(FetchHttpClient.layer));
