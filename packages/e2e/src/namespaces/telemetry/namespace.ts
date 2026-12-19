import { createServer } from "node:http";

import { implementNamespace } from "@nodecg/server";
import { Exit, Option, Schema, Tracer } from "effect";

import { telemetryManifest } from "./manifest.ts";

const spans: Array<Tracer.NativeSpan> = [];

export const tracer = Tracer.make({
	span: (options) => {
		const span = new Tracer.NativeSpan(options);
		spans.push(span);
		return span;
	},
});

const bodies: Array<Buffer> = [];

export const collector = createServer((request, response) => {
	const chunks: Array<Buffer> = [];
	request.on("data", (chunk: Buffer) => {
		chunks.push(chunk);
	});
	request.on("end", () => {
		bodies.push(Buffer.concat(chunks));
		response.end();
	});
});

const isString = Schema.is(Schema.String);

export const telemetry = implementNamespace(telemetryManifest, {
	seedReplicant: { score: () => 0 },
	implementRpc: {
		hasExport: (text) =>
			bodies.some((body) => body.includes("-browser") && body.includes(text)),
		endedSpans: (name) =>
			spans.flatMap(({ name: spanName, status, parent, attributes }) => {
				if (spanName !== name || status._tag !== "Ended") {
					return [];
				}
				const path = attributes.get("url.path");
				const query = attributes.get("url.query");
				return [
					{
						root: Option.isNone(parent),
						failed: Exit.isFailure(status.exit),
						path: isString(path) ? path : null,
						query: isString(query) ? query : null,
					},
				];
			}),
	},
});
