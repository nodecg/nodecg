import { LogLevel, Schema, SchemaTransformation } from "effect";

export const LogLevelSchema = Schema.String.pipe(
	Schema.decodeTo(Schema.String, SchemaTransformation.toLowerCase()),
	Schema.decodeTo(Schema.String, SchemaTransformation.capitalize()),
	Schema.decodeTo(Schema.Literals(LogLevel.values)),
);
