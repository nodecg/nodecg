import {
	type FieldFailure,
	FieldPermissionDenied,
	FieldUnavailable,
	type ReplicantField,
} from "@nodecg/browser";
import {
	act,
	Profiler,
	type ReactNode,
	startTransition,
	Suspense,
} from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, onTestFinished, test } from "vitest";
import { mock } from "vitest-mock-extended";

import { useField } from "./field.ts";

const denied = FieldPermissionDenied.make({
	namespace: ["root"],
	name: "count",
});

const unavailable = FieldUnavailable.make({
	namespace: ["root"],
	name: "count",
});

const fieldStub = () => {
	const field = mock<ReplicantField<number>>();
	const first = Promise.withResolvers<number>();
	field.get.mockReturnValue(first.promise);
	const listeners = new Set<Parameters<typeof field.subscribe>>();
	field.subscribe.mockImplementation((...listener) => {
		const [onValue, onError] = listener;
		listeners.add(listener);
		void field.get().then((value) => onValue(value, undefined), onError);
		return () => {
			listeners.delete(listener);
		};
	});
	const set = (value: number) => {
		first.resolve(value);
		field.get.mockResolvedValue(value);
		for (const [onValue] of listeners) {
			void onValue(value, undefined);
		}
	};
	const fail = (failure: FieldFailure) => {
		first.reject(failure);
		field.get.mockRejectedValue(failure);
		for (const [, onError] of listeners) {
			onError?.(failure);
		}
	};
	return { field, set, fail, listening: () => listeners.size };
};

const Count = ({ field }: { field: ReplicantField<number> }) => {
	const count = useField(field);
	return <p>{count}</p>;
};

const render = async (node: ReactNode) => {
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	const unmount = () => act(async () => root.unmount());
	onTestFinished(async () => {
		await unmount();
		container.remove();
	});
	const screens: string[] = [];
	const recordScreen = () => {
		if (screens.at(-1) !== container.innerText) {
			screens.push(container.innerText);
		}
	};
	const rerender = (next: ReactNode) =>
		root.render(
			<Profiler id="screen" onRender={recordScreen}>
				<Suspense fallback={<p>loading</p>}>{next}</Suspense>
			</Profiler>,
		);
	await act(async () => rerender(node));
	return { screens, rerender, unmount };
};

describe("first load", () => {
	test("suspends until the first value", async () => {
		const { field, set } = fieldStub();

		const { screens } = await render(<Count field={field} />);
		expect(screens).toEqual(["loading"]);

		await act(async () => set(1));
		expect(screens).toEqual(["loading", "1"]);
	});

	test("suspends while unavailable until the field recovers", async () => {
		const { field, set, fail } = fieldStub();
		const { screens } = await render(<Count field={field} />);

		await act(async () => fail(unavailable));
		expect(screens).toEqual(["loading"]);

		await act(async () => set(1));
		expect(screens).toEqual(["loading", "1"]);
	});

	test("throws a failure", async () => {
		const { field, fail } = fieldStub();
		const { screens } = await render(<Count field={field} />);

		await expect(act(async () => fail(denied))).rejects.toBe(denied);
		expect(screens).toEqual(["loading"]);
	});
});

describe("mounted", () => {
	const renderShowingOne = async () => {
		const { field, set, fail } = fieldStub();
		const { screens } = await render(<Count field={field} />);
		await act(async () => set(1));
		return { set, fail, screens };
	};

	test("renders the next value", async () => {
		const { set, screens } = await renderShowingOne();

		await act(async () => set(2));
		expect(screens).toEqual(["loading", "1", "2"]);
	});

	test("keeps the value while unavailable until the next value", async () => {
		const { set, fail, screens } = await renderShowingOne();

		await act(async () => fail(unavailable));
		expect(screens).toEqual(["loading", "1"]);

		await act(async () => set(2));
		expect(screens).toEqual(["loading", "1", "2"]);
	});

	test("throws a failure", async () => {
		const { fail, screens } = await renderShowingOne();

		await expect(act(async () => fail(denied))).rejects.toBe(denied);
		expect(screens).toEqual(["loading", "1"]);
	});

	test("throws a failure while unavailable", async () => {
		const { fail, screens } = await renderShowingOne();

		await act(async () => fail(unavailable));
		await expect(act(async () => fail(denied))).rejects.toBe(denied);
		expect(screens).toEqual(["loading", "1"]);
	});
});

describe("another field", () => {
	test("suspends without showing the old value", async () => {
		const first = fieldStub();
		const second = fieldStub();
		const { screens, rerender } = await render(<Count field={first.field} />);
		await act(async () => first.set(1));

		await act(async () => rerender(<Count field={second.field} />));
		await act(async () => second.set(2));
		expect(screens).toEqual(["loading", "1", "loading", "2"]);
	});

	test("keeps the old value in a transition", async () => {
		const first = fieldStub();
		const second = fieldStub();
		const { screens, rerender } = await render(<Count field={first.field} />);
		await act(async () => first.set(1));

		await act(async () =>
			startTransition(() => rerender(<Count field={second.field} />)),
		);
		expect(screens).toEqual(["loading", "1"]);

		await act(async () => second.set(2));
		expect(screens).toEqual(["loading", "1", "2"]);
	});
});

describe("lifetime", () => {
	test("listens only while mounted", async () => {
		const { field, set, listening } = fieldStub();
		const { unmount } = await render(<Count field={field} />);
		await act(async () => set(1));
		expect(listening()).toBe(1);

		await unmount();
		expect(listening()).toBe(0);
	});

	test("listens once more while unavailable until the next value", async () => {
		const { field, set, fail, listening } = fieldStub();
		await render(<Count field={field} />);
		await act(async () => set(1));

		await act(async () => fail(unavailable));
		await act(async () => fail(unavailable));
		expect(listening()).toBe(2);

		await act(async () => set(2));
		expect(listening()).toBe(1);
	});

	test("loads again after a remount", async () => {
		const { field, set } = fieldStub();
		const first = await render(<Count field={field} />);
		await act(async () => set(1));
		await first.unmount();
		set(2);

		const second = await render(<Count field={field} />);
		expect(second.screens).toEqual(["loading", "2"]);
	});
});
