import path from "node:path";

import { playwright } from "@vitest/browser-playwright";
import getPort from "get-port";
import { defineProject } from "vitest/config";

import { scanSuites } from "./src/namespaces/suites.ts";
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

const suites = await scanSuites();

export const projects = await Promise.all(
	BROWSERS.map(async (browser, index) => {
		const vitePort = await getPort();
		const backends = await Promise.all(
			suites.map(async (suite) =>
				Backend.make({
					name: suite.name,
					serverEntry: suite.serverEntry,
					port: await getPort(),
					superadmins: suite.config.superadmins.join(","),
					baseUrl: `http://localhost:${vitePort}/s/${suite.name}`,
					otlpEndpoint: suite.config.collector
						? `http://localhost:${await getPort()}`
						: "",
					dev: suite.config.dev,
					suiteDir: suite.config.dev
						? path.join(
								import.meta.dirname,
								".temp",
								`${suite.name}-${browser}`,
							)
						: suite.dir,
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
