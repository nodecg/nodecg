import { FieldFailure } from "@nodecg/browser";
import { Schema } from "effect";
import { Component, type PropsWithChildren, type ReactNode } from "react";

const isFieldFailure = Schema.is(FieldFailure);

interface FieldErrorBoundaryState {
	readonly caught: { readonly error: unknown } | undefined;
}

export class FieldErrorBoundary extends Component<
	PropsWithChildren<{
		readonly fallback: (failure: FieldFailure) => ReactNode;
	}>,
	FieldErrorBoundaryState
> {
	override state: FieldErrorBoundaryState = { caught: undefined };

	static getDerivedStateFromError(error: unknown) {
		return { caught: { error } };
	}

	override render() {
		const { caught } = this.state;
		if (caught === undefined) {
			return this.props.children;
		}
		if (!isFieldFailure(caught.error)) {
			throw caught.error;
		}
		return this.props.fallback(caught.error);
	}
}
