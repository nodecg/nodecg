import path from "node:path";

import { playwright } from "@vitest/browser-playwright";
import getPort from "get-port";
import { defineProject } from "vitest/config";

import { Backend, encodeBackends } from "./src/server/backend.ts";
import {
	navigate,
	readSuiteFile,
	removeSuiteFile,
	restartServer,
	waitHotReloadClient,
	watchHotReloadClient,
	writeSuiteFile,
} from "./src/server/browser-commands.ts";

const BROWSERS = ["chromium", "firefox", "webkit"] as const;

const backendsSetup = [
	{ name: "main", superadmins: "dev:root" },
	{ name: "replicant-persistence" },
	{ name: "telemetry", enableOtlp: true },
	{ name: "vite-pages-dev", dev: true },
];

export const projects = await Promise.all(
	BROWSERS.map(async (browser, index) => {
		const vitePort = await getPort();
		const backends = await Promise.all(
			backendsSetup.map(async ({ name, superadmins, enableOtlp, dev }) =>
				Backend.make({
					name,
					serverEntry: path.join(
						import.meta.dirname,
						"src/server/backends",
						`${name}.ts`,
					),
					port: await getPort(),
					superadmins: superadmins ?? "",
					baseUrl: `http://localhost:${vitePort}/s/${name}`,
					otlpEndpoint: enableOtlp ? `http://localhost:${await getPort()}` : "",
					dev: dev ?? false,
					suiteDir: path.join(
						import.meta.dirname,
						".temp",
						`${name}-${browser}`,
					),
				}),
			),
		);
		const proxy = Object.fromEntries(
			backends.map((backend) => [
				`^/s/${backend.name}/`,
				{ target: `http://localhost:${backend.port}`, ws: true },
			]),
		);
		return defineProject({
			root: import.meta.dirname,
			server: { port: vitePort, strictPort: true, proxy },
			test: {
				name: `e2e-${browser}`,
				sequence: { groupOrder: index + 2 }, // 0 and 1 are unit tests
				fileParallelism: false,
				include: ["tests/**/*.test.{ts,tsx}"],
				env: { E2E_BACKENDS: encodeBackends(backends) },
				api: { port: vitePort, strictPort: true },
				browser: {
					enabled: true,
					provider: playwright(),
					headless: true,
					instances: [{ browser, globalSetup: "./src/server/global-setup.ts" }],
					screenshotFailures: false,
					commands: {
						navigate,
						restartServer,
						readSuiteFile,
						writeSuiteFile,
						removeSuiteFile,
						watchHotReloadClient,
						waitHotReloadClient,
					},
				},
			},
		});
	}),
);
