import { loadNamespace } from "@nodecg/client";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { suiteBase } from "../../src/client/suite-base.ts";
import { mainManifest } from "../../src/shared/main-manifest.ts";

const base = suiteBase("main");

describe("cross-namespace rpc via ctx.children", () => {
	test("an rpc writes its child's replicant", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const cross = root.children.crossNamespace;
		const { library } = cross.children;
		const before = await library.replicant.score.get();

		const returned = await cross.rpc.addScore.call(5);

		expect(returned).toBe(before + 5);
		expect(await library.replicant.score.get()).toBe(before + 5);
	});
});

describe("cross-namespace computed via ctx.children", () => {
	test("recomputes when the source in its child changes", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const cross = root.children.crossNamespace;
		const { library } = cross.children;
		const score = await library.replicant.score.get();

		expect(await cross.computed.scaledScore.get()).toBe(score * 2);

		const received: number[] = [];
		const cancel = cross.computed.scaledScore.subscribe((value) => {
			received.push(value);
		});
		onTestFinished(() => cancel());
		await vi.waitFor(() => expect(received.at(-1)).toBe(score * 2));

		await cross.rpc.addScore.call(3);

		await vi.waitFor(() => expect(received.at(-1)).toBe((score + 3) * 2));
	});
});
