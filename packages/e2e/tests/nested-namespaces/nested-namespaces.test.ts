import { loadNamespace } from "@nodecg/client";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { makeAuthHelpers } from "../../src/client/auth.ts";
import { suiteBase } from "../../src/client/suite-base.ts";
import { nestTimeManifest } from "../../src/namespaces/nested-namespaces/manifest.ts";
import { mainManifest } from "../../src/shared/main-manifest.ts";

const base = suiteBase("main");
const { createUser, grantAsAdmin, login, logout } = makeAuthHelpers(base);

const framePage = (url: string) => {
	const frame = document.createElement("iframe");
	frame.src = url;
	document.body.append(frame);
	onTestFinished(() => frame.remove());
	return frame;
};

describe("children", () => {
	test("a child loads with its parent", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { assets } = root.children.nestedNamespaces.children;

		expect(await assets.replicant.files.get()).toBe(4);
	});
});

describe("shared children", () => {
	test("a read through one use sees a write through the other", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { first, second } = root.children.nestedNamespaces.children;

		await first.children.clock.replicant.value.set(3);

		expect(await second.children.time.replicant.value.get()).toBe(3);
	});

	test("a subscriber at one use gets a write at the other", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { first, second } = root.children.nestedNamespaces.children;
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

describe("pages", () => {
	test("the parent loads a child's page", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { clock } = root.children.nestedNamespaces.children.first.children;

		const frame = framePage(clock.page.dashboard.time.url);

		await vi.waitFor(() =>
			expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
				"Time",
			),
		);
	});

	test("a page loads with its namespace as the root", async () => {
		const time = await loadNamespace(nestTimeManifest, { baseUrl: base });
		onTestFinished(time.dispose);

		const frame = framePage(time.page.dashboard.time.url);

		await vi.waitFor(() =>
			expect(frame.contentDocument?.querySelector("h1")?.textContent).toBe(
				"Time",
			),
		);
	});

	test("a declared page with no file answers 404", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { clock } = root.children.nestedNamespaces.children.first.children;

		const res = await fetch(clock.page.dashboard.absent.url);

		expect(res.status).toBe(404);
	});
});

describe("role links", () => {
	test("the parent role lets its holder write the child", async () => {
		const operatorUserId = await createUser("nest-operator");
		await grantAsAdmin(operatorUserId, {
			namespace: ["e2e-main", "nestedNamespaces"],
			name: "operator",
		});
		await login("nest-operator");
		onTestFinished(logout);
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { assets } = root.children.nestedNamespaces.children;

		await assets.replicant.uploads.set(3);

		expect(await assets.replicant.uploads.get()).toBe(3);
	});

	test("a parent role without a link cannot write the child", async () => {
		const viewerUserId = await createUser("viewer");
		await grantAsAdmin(viewerUserId, {
			namespace: ["e2e-main", "nestedNamespaces"],
			name: "viewer",
		});
		await login("viewer");
		onTestFinished(logout);
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { assets } = root.children.nestedNamespaces.children;

		await expect(assets.replicant.uploads.set(1)).rejects.toThrow(
			/Permission denied/,
		);
	});
});
