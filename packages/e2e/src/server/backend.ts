import { Schema } from "effect";

export const Backend = Schema.Struct({
	name: Schema.String,
	serverEntry: Schema.String,
	port: Schema.Int,
	superadmins: Schema.String,
	baseUrl: Schema.String,
	otlpEndpoint: Schema.String,
	dev: Schema.Boolean,
	suiteDir: Schema.String,
});
export type Backend = typeof Backend.Type;

const Backends = Backend.pipe(Schema.Array, Schema.fromJsonString);

export const decodeBackends = Schema.decodeUnknownSync(Backends);
export const encodeBackends = Schema.encodeSync(Backends);
