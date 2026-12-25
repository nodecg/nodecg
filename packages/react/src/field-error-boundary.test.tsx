import { FieldPermissionDenied } from "@nodecg/browser";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

import { FieldErrorBoundary } from "./field-error-boundary.ts";

const denied = FieldPermissionDenied.make({
	namespace: ["root"],
	name: "count",
});

const render = async (node: ReactNode) => {
	const container = document.createElement("div");
	const root = createRoot(container);
	onTestFinished(() => act(async () => root.unmount()));
	await act(async () => root.render(node));
	return container;
};

const Fail = ({ error }: { error: unknown }): never => {
	throw error;
};

test("renders its children", async () => {
	const container = await render(
		<FieldErrorBoundary fallback={() => <p>failed</p>}>
			<p>fine</p>
		</FieldErrorBoundary>,
	);
	expect(container.textContent).toBe("fine");
});

test("renders the fallback with a field failure", async () => {
	const container = await render(
		<FieldErrorBoundary fallback={(failure) => <p>{failure.message}</p>}>
			<Fail error={denied} />
		</FieldErrorBoundary>,
	);
	expect(container.textContent).toBe(denied.message);
});

test("passes any other error up", async () => {
	const error = new Error("boom");
	await expect(
		render(
			<FieldErrorBoundary fallback={() => <p>failed</p>}>
				<Fail error={error} />
			</FieldErrorBoundary>,
		),
	).rejects.toBe(error);
});
