import { type ChildProcess, fork } from "node:child_process";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { OperatingSystemService } from "@nodecg/server";
import {
	Cause,
	Duration,
	Effect,
	Exit,
	FiberSet,
	FileSystem,
	Layer,
	ManagedRuntime,
	Match,
	Path,
	Schema,
	Scope,
	SynchronizedRef,
} from "effect";
import type { TestProject } from "vitest/node";

import { type Backend, decodeBackends } from "./backend.ts";
import { waitForReady } from "./report-ready.ts";
import {
	Restarted,
	RestartError,
	restartChannelName,
	RestartRequest,
} from "./restart-channel.ts";

const isRestartRequest = Schema.is(RestartRequest);

const makeSuiteDir = Effect.fn(function* (backend: Backend) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* fs.remove(backend.suiteDir, { recursive: true, force: true });
	yield* Effect.acquireRelease(
		fs.copy(
			path.join(
				import.meta.dirname,
				"../namespaces",
				backend.name,
				"src/browser",
			),
			path.join(backend.suiteDir, "src", "browser"),
		),
		() =>
			fs
				.remove(backend.suiteDir, { recursive: true })
				.pipe(Effect.catchTag("PlatformError", Effect.die)),
	);
});

const exited = (child: ChildProcess) =>
	child.exitCode !== null || child.signalCode !== null;

const onceExit = (child: ChildProcess): Effect.Effect<void> =>
	Effect.callback((resume) => {
		if (exited(child)) {
			resume(Effect.void);
			return;
		}
		const handler = () => resume(Effect.void);
		child.once("exit", handler);
		return Effect.sync(() => child.removeListener("exit", handler));
	});

class SuiteServerExited extends Schema.TaggedError<SuiteServerExited>()(
	"SuiteServerExited",
	{
		suite: Schema.String,
		code: Schema.NullOr(Schema.Int),
	},
) {
	override readonly message = `suite server ${this.suite} exited before ready (${this.code})`;
}

const forkServer = Effect.fn(function* (backend: Backend, dataDir: string) {
	const scope = yield* Scope.fork(yield* Effect.scope);
	const child = yield* Effect.acquireRelease(
		Effect.sync(() =>
			fork(backend.serverEntry, {
				env: {
					NODECG_PORT: String(backend.port),
					NODECG_BASE_URL: backend.baseUrl,
					NODECG_DATA_DIR: dataDir,
					NODECG_SUPERADMINS: backend.superadmins,
					OTEL_EXPORTER_OTLP_ENDPOINT: backend.otlpEndpoint,
					NODECG_DEV: String(backend.dev),
					NODECG_LOG_LEVEL: "warn",
					E2E_SUITE_DIR: backend.suiteDir,
				},
				stdio: ["ignore", "inherit", "inherit", "ipc"],
			}),
		),
		stopChild,
	).pipe(Scope.provide(scope));
	yield* Effect.raceFirst(
		waitForReady(child),
		Effect.flatMap(onceExit(child), () =>
			SuiteServerExited.make({ suite: backend.name, code: child.exitCode }),
		),
	);
	return scope;
});

const stopChild = (child: ChildProcess) =>
	Effect.gen(function* () {
		if (exited(child)) {
			return;
		}
		Match.value(yield* OperatingSystemService).pipe(
			Match.when("windows", () => child.send("shutdown")),
			Match.whenOr("macos", "linux", () => child.kill()),
			Match.exhaustive,
		);
		yield* onceExit(child).pipe(
			Effect.timeoutOrElse({
				duration: Duration.seconds(2),
				orElse: () =>
					Effect.gen(function* () {
						child.kill("SIGKILL");
						yield* onceExit(child);
					}),
			}),
		);
	});

interface SuiteServer {
	readonly backend: Backend;
	readonly dataDir: string;
	readonly scope: SynchronizedRef.SynchronizedRef<Scope.Closeable>;
}

const restartServer = Effect.fn(function* (server: SuiteServer) {
	yield* SynchronizedRef.updateEffect(server.scope, (current) =>
		Effect.gen(function* () {
			yield* Scope.close(current, Exit.void);
			return yield* forkServer(server.backend, server.dataDir);
		}),
	);
});

const startServer = Effect.fn(function* (backend: Backend) {
	const fs = yield* FileSystem.FileSystem;
	const dataDir = yield* fs.makeTempDirectoryScoped({
		prefix: `nodecg-e2e-${backend.name}-`,
	});
	if (backend.dev) {
		yield* makeSuiteDir(backend);
	}
	const scope = yield* SynchronizedRef.make(
		yield* forkServer(backend, dataDir),
	);
	const server: SuiteServer = { backend, dataDir, scope };
	const runPromise = yield* FiberSet.makeRuntimePromise<
		OperatingSystemService | Scope.Scope
	>();
	const channel = yield* Effect.acquireRelease(
		Effect.sync(() => new BroadcastChannel(restartChannelName)),
		(channel) => Effect.sync(() => channel.close()),
	);
	channel.onmessage = ({ data }) => {
		if (!isRestartRequest(data) || data.port !== backend.port) {
			return;
		}
		void runPromise(
			Effect.gen(function* () {
				const reply = yield* restartServer(server).pipe(
					Effect.matchCause({
						onSuccess: () => Restarted.make({ port: data.port }),
						onFailure: (cause) =>
							RestartError.make({
								port: data.port,
								message: Cause.pretty(cause),
							}),
					}),
				);
				channel.postMessage(reply);
			}),
		);
	};
});

export default async function setup(project: TestProject) {
	const backendsEnv = project.config.env["E2E_BACKENDS"];
	if (typeof backendsEnv !== "string") {
		throw new Error("E2E_BACKENDS environment variable is not set");
	}
	const backends = decodeBackends(backendsEnv);
	const runtime = Effect.forEach(backends, startServer, {
		concurrency: "unbounded",
		discard: true,
	}).pipe(
		Layer.effectDiscard,
		Layer.provide(
			Layer.merge(NodeServices.layer, OperatingSystemService.layer),
		),
		ManagedRuntime.make,
	);
	await runtime.context();
	return () => runtime.dispose();
}
