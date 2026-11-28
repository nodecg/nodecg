import { loadNamespace } from "@nodecg/client";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { makeAuthHelpers } from "../../src/client/auth.ts";
import { suiteBase } from "../../src/client/suite-base.ts";
import { nestManifest } from "./manifest.ts";

const base = suiteBase("nested-namespaces");
const { createUser, grantAsAdmin, login, logout } = makeAuthHelpers(base);

describe("children", () => {
	test("a child loads with its parent", async () => {
		const root = await loadNamespace(nestManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { assets } = root.children;

		expect(await assets.replicant.files.get()).toBe(4);
	});
});

describe("shared children", () => {
	test("a read through one use sees a write through the other", async () => {
		const root = await loadNamespace(nestManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { first, second } = root.children;

		await first.children.clock.replicant.value.set(3);

		expect(await second.children.time.replicant.value.get()).toBe(3);
	});

	test("a subscriber at one use gets a write at the other", async () => {
		const root = await loadNamespace(nestManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { first, second } = root.children;
		const received: number[] = [];
		const cancel = second.children.time.replicant.value.subscribe((value) => {
			received.push(value);
		});
		onTestFinished(() => cancel());
		await vi.waitFor(() => expect(received).not.toHaveLength(0));

		await first.children.clock.replicant.value.set(7);

		await vi.waitFor(() => expect(received.at(-1)).toBe(7));
	});
});

describe("role links", () => {
	test("the parent role lets its holder write the child", async () => {
		const operatorUserId = await createUser("operator");
		await grantAsAdmin(operatorUserId, {
			namespace: ["e2e-nest"],
			name: "operator",
		});
		await login("operator");
		onTestFinished(logout);
		const root = await loadNamespace(nestManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { assets } = root.children;

		await assets.replicant.uploads.set(3);

		expect(await assets.replicant.uploads.get()).toBe(3);
	});

	test("a parent role without a link cannot write the child", async () => {
		const viewerUserId = await createUser("viewer");
		await grantAsAdmin(viewerUserId, {
			namespace: ["e2e-nest"],
			name: "viewer",
		});
		await login("viewer");
		onTestFinished(logout);
		const root = await loadNamespace(nestManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { assets } = root.children;

		await expect(assets.replicant.uploads.set(1)).rejects.toThrow(
			/Permission denied/,
		);
	});
});
