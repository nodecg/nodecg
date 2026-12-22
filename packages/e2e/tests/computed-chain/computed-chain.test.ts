import { derive, loadNamespace } from "@nodecg/client";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { suiteBase } from "../../src/client/suite-base.ts";
import { mainManifest } from "../../src/shared/main-manifest.ts";

const base = suiteBase("main");

describe("chained computed over the wire", () => {
	test("reads through the chain", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.points.set(12);
		await chain.replicant.target.set(10);

		expect(await chain.computed.lead.get()).toBe(2);
		expect(await chain.computed.status.get()).toBe("ahead");
	});

	test("a replicant write streams through both computed levels and dedupes", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.points.set(0);
		await chain.replicant.target.set(0);

		const statuses: string[] = [];
		const cancel = chain.computed.status.subscribe((value) => {
			statuses.push(value);
		});
		onTestFinished(() => cancel());

		await vi.waitFor(() => expect(statuses).toEqual(["level"]));

		await chain.replicant.points.set(2);
		await vi.waitFor(() => expect(statuses).toEqual(["level", "ahead"]));

		await chain.replicant.points.set(3);
		await chain.replicant.points.set(-2);
		await vi.waitFor(() =>
			expect(statuses).toEqual(["level", "ahead", "behind"]),
		);
	});

	test("a failing computed's error leaves out what it threw", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.denominator.set(0);
		onTestFinished(() => chain.replicant.denominator.set(2));

		const onError = vi.fn();
		const cancel = chain.computed.fraction.subscribe(() => {}, onError);
		onTestFinished(() => cancel());

		await vi.waitFor(() =>
			expect(onError).toHaveBeenCalledWith(
				expect.objectContaining({
					message:
						'Field "fraction" in "e2e-main/computedChain/chain" is currently unavailable: Computing computed field "fraction" in "e2e-main/computedChain/chain" failed',
				}),
			),
		);
	});

	test("failing computed rejects with FieldUnavailable", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.denominator.set(0);
		onTestFinished(() => chain.replicant.denominator.set(2));

		await expect(chain.computed.fraction.get()).rejects.toMatchObject({
			_tag: "FieldUnavailable",
			namespace: ["e2e-main", "computedChain", "chain"],
			name: "fraction",
			detail:
				'Computing computed field "fraction" in "e2e-main/computedChain/chain" failed',
		});
	});

	test("a failing computed recovers on the same subscription", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.denominator.set(0);
		onTestFinished(() => chain.replicant.denominator.set(2));

		const values: number[] = [];
		const onError = vi.fn();
		const cancel = chain.computed.fraction.subscribe((value) => {
			values.push(value);
		}, onError);
		onTestFinished(() => cancel());
		const unavailable = expect.objectContaining({
			_tag: "FieldUnavailable",
			namespace: ["e2e-main", "computedChain", "chain"],
			name: "fraction",
		});
		await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(unavailable));

		await chain.replicant.denominator.set(2);
		await vi.waitFor(() => expect(values).toEqual([0.5]));

		await chain.replicant.denominator.set(0);
		await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(2));
		await chain.replicant.denominator.set(4);
		await vi.waitFor(() => expect(values).toEqual([0.5, 0.25]));
	});

	test("the intermediate computed streams its own values", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.points.set(4);
		await chain.replicant.target.set(1);

		const leads: number[] = [];
		const cancel = chain.computed.lead.subscribe((value) => {
			leads.push(value);
		});
		onTestFinished(() => cancel());

		await vi.waitFor(() => expect(leads).toEqual([3]));
		await chain.replicant.target.set(2);
		await vi.waitFor(() => expect(leads).toEqual([3, 2]));
	});
});

describe("client derive over the wire", () => {
	test("derives locally off server-pushed replicants", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.points.set(1);
		await chain.replicant.target.set(1);

		const verdict = derive((get) => {
			const points = get(chain.replicant.points);
			const target = get(chain.replicant.target);
			return points >= target ? "made it" : "keep going";
		});

		const seen: string[] = [];
		const unsubscribe = verdict.subscribe((value) => {
			seen.push(value);
		});
		onTestFinished(() => unsubscribe());

		await vi.waitFor(() => expect(seen.at(-1)).toBe("made it"));

		await chain.replicant.target.set(5);
		await vi.waitFor(() => expect(seen.at(-1)).toBe("keep going"));
	});

	test("a derive can read a server computed too", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.points.set(7);
		await chain.replicant.target.set(3);

		const caption = derive((get) => `lead: ${get(chain.computed.lead)}`);

		expect(await caption.get()).toBe("lead: 4");
	});

	test("dedupes an object result through the equals option", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const chain = root.children.computedChain.children.chain;
		await chain.replicant.points.set(5);
		await chain.replicant.target.set(0);

		const standing = derive(
			(get) => ({
				ahead: get(chain.replicant.points) >= get(chain.replicant.target),
			}),
			{ equals: (a, b) => a.ahead === b.ahead },
		);

		const seen: boolean[] = [];
		const unsubscribe = standing.subscribe((value) => {
			seen.push(value.ahead);
		});
		onTestFinished(() => unsubscribe());
		await vi.waitFor(() => expect(seen).toEqual([true]));

		await chain.replicant.points.set(9);
		await chain.replicant.target.set(2);
		await chain.replicant.points.set(-4);
		await vi.waitFor(() => expect(seen).toEqual([true, false]));
	});

	test("derives across two namespaces off a computed and a replicant", async () => {
		const root = await loadNamespace(mainManifest, { baseUrl: base });
		onTestFinished(root.dispose);
		const { chain, cross } = root.children.computedChain.children;
		await chain.replicant.points.set(6);
		await chain.replicant.target.set(2);

		const weighted = derive(
			(get) => get(chain.computed.lead) * get(cross.replicant.factor),
		);

		expect(await weighted.get()).toBe(8);

		const seen: number[] = [];
		const unsubscribe = weighted.subscribe((value) => {
			seen.push(value);
		});
		onTestFinished(() => unsubscribe());
		await vi.waitFor(() => expect(seen.at(-1)).toBe(8));

		await chain.replicant.points.set(10);
		await vi.waitFor(() => expect(seen.at(-1)).toBe(16));
	});
});
