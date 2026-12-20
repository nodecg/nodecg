import { Cause, Effect, Option } from "effect";
import {
	HttpMiddleware,
	HttpServerError,
	type HttpServerResponse,
} from "effect/http";

export const logServerError = HttpMiddleware.make(
	<E, R>(handler: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
		handler.pipe(
			Effect.tapCause((cause) => {
				const [response, failure] =
					HttpServerError.causeResponseStripped(cause);
				return failure.pipe(
					Option.filter(
						(failure) =>
							response.status >= 500 && !Cause.hasInterruptsOnly(failure),
					),
					Option.match({
						onNone: () => Effect.void,
						onSome: (failure) =>
							Effect.logError("Server error while handling request", failure),
					}),
				);
			}),
		),
);
