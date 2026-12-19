import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { Schema } from "effect";
import type { Page, WebSocket } from "playwright";
import type { BrowserCommand, BrowserCommandContext } from "vitest/node";

import { decodeBackends } from "./backend.ts";
import {
	restartChannelName,
	RestartReply,
	RestartRequest,
} from "./restart-channel.ts";

export const navigate: BrowserCommand<[url: string]> = async (ctx, url) => {
	const page = await ctx.context.newPage();
	try {
		const res = await page.goto(url);
		if (res === null || !res.ok()) {
			throw new Error(
				`Navigation to ${url} ended with status ${res?.status() ?? "none"}`,
			);
		}
	} finally {
		await page.close();
	}
};

const findBackend = (ctx: BrowserCommandContext, suite: string) => {
	const backendsEnv = ctx.project.config.env["E2E_BACKENDS"];
	if (typeof backendsEnv !== "string") {
		throw new Error("E2E_BACKENDS environment variable is not set");
	}
	const backend = decodeBackends(backendsEnv).find(
		({ name }) => name === suite,
	);
	if (typeof backend === "undefined") {
		throw new Error(`No server for suite "${suite}"`);
	}
	return backend;
};

const resolveSuiteFile = (
	ctx: BrowserCommandContext,
	suite: string,
	file: string,
) => {
	const backend = findBackend(ctx, suite);
	if (!backend.dev) {
		throw new Error(
			`Suite "${suite}" runs from its committed folder, only dev suites run from a temp folder`,
		);
	}
	return path.join(backend.suiteDir, file);
};

export const readSuiteFile: BrowserCommand<[suite: string, file: string]> = (
	ctx,
	suite,
	file,
) => readFile(resolveSuiteFile(ctx, suite, file), "utf8");

export const writeSuiteFile: BrowserCommand<
	[suite: string, file: string, content: string]
> = (ctx, suite, file, content) =>
	writeFile(resolveSuiteFile(ctx, suite, file), content);

export const removeSuiteFile: BrowserCommand<[suite: string, file: string]> = (
	ctx,
	suite,
	file,
) => rm(resolveSuiteFile(ctx, suite, file), { force: true });

const hotReloadClients = new WeakMap<Page, Promise<void>>();

export const watchHotReloadClient: BrowserCommand<[]> = ({ page }) => {
	const { promise, resolve } = Promise.withResolvers<void>();
	const onSocket = (socket: WebSocket) =>
		socket.on("framesent", ({ payload }) => {
			if (payload.includes("vite:client-connected")) {
				page.off("websocket", onSocket);
				resolve();
			}
		});
	page.on("websocket", onSocket);
	hotReloadClients.set(page, promise);
};

export const waitHotReloadClient: BrowserCommand<[]> = ({ page }) => {
	const client = hotReloadClients.get(page);
	if (typeof client === "undefined") {
		throw new Error(
			"No hot-reload client is watched, call watchHotReloadClient first",
		);
	}
	return client;
};

const isRestartReply = Schema.is(RestartReply);

export const restartServer: BrowserCommand<[suite: string]> = async (
	ctx,
	suite,
) => {
	const backend = findBackend(ctx, suite);
	const channel = new BroadcastChannel(restartChannelName);
	try {
		const { promise, resolve } =
			Promise.withResolvers<typeof RestartReply.Type>();
		channel.onmessage = ({ data }) => {
			if (isRestartReply(data) && data.port === backend.port) {
				resolve(data);
			}
		};
		channel.postMessage(RestartRequest.make({ port: backend.port }));
		const reply = await promise;
		if (reply._tag === "RestartError") {
			throw new Error(
				`Restarting the server for suite "${suite}" failed: ${reply.message}`,
			);
		}
	} finally {
		channel.close();
	}
};
