import { loadNamespace } from "@nodecg/client";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { suiteBase } from "../../src/client/suite-base.ts";
import { mainManifest } from "../../src/shared/main-manifest.ts";

const base = suiteBase("main");

describe("entry-script namespace handles", () => {
	test("a source change is mirrored by the entry script's handle subscription", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const ns = root.children.serverHandles;

		await ns.replicant.mirrorSource.set(21);

		await vi.waitFor(async () => {
			expect(await ns.replicant.mirror.get()).toBe(21);
		});
	});

	test("lifecycle hooks run in order up to listening", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);

		await vi.waitFor(async () => {
			expect(
				await root.children.serverHandles.replicant.lifecycle.get(),
			).toEqual([
				"afterLoad",
				"beforeListen",
				expect.stringMatching(/^afterListen http:\/\/\S+:\d+$/),
			]);
		});
	});
});
