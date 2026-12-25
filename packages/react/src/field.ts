import {
	type ComputedField,
	type DerivedHandle,
	FieldUnavailable,
	type ReplicantField,
} from "@nodecg/browser";
import { Data, Schema } from "effect";
import { startTransition, use, useEffect, useState } from "react";

type Field<T> = ReplicantField<T> | ComputedField<T> | DerivedHandle<T>;

type FieldState<T> = Data.TaggedEnum<{
	Ready: { readonly value: T };
	Failed: { readonly error: unknown };
}>;
interface FieldStateDefinition extends Data.TaggedEnum.WithGenerics<1> {
	readonly taggedEnum: FieldState<this["A"]>;
}
const FieldState = Data.taggedEnum<FieldStateDefinition>();
const isFailed = FieldState.$is("Failed");

const isUnavailable = Schema.is(FieldUnavailable);

const readAfterFailure = <T>(field: Field<T>, error: unknown) => {
	const read = Promise.withResolvers<T>();
	if (!isUnavailable(error)) {
		read.reject(error);
		return read.promise;
	}
	const recovery = Promise.withResolvers<void>();
	const unsubscribe = field.subscribe(
		(value) => {
			read.resolve(value);
			recovery.resolve();
		},
		(failure) => {
			if (!isUnavailable(failure)) {
				read.reject(failure);
				recovery.reject(failure);
			}
		},
	);
	recovery.promise.then(unsubscribe).catch(unsubscribe);
	return read.promise;
};

const reads = new WeakMap<object, Promise<unknown>>();
const getRead = <T>(field: Field<T>) => {
	const existing = reads.get(field) as Promise<T> | undefined;
	if (existing !== undefined) {
		return existing;
	}
	const read = field
		.get()
		.catch((error: unknown) => readAfterFailure(field, error));
	reads.set(field, read);
	return read;
};

const failedReads = new WeakMap<object, Promise<unknown>>();
const getFailedRead = <T>(
	field: Field<T>,
	failed: { readonly error: unknown },
) => {
	const existing = failedReads.get(failed) as Promise<T> | undefined;
	if (existing !== undefined) {
		return existing;
	}
	const read = readAfterFailure(field, failed.error);
	failedReads.set(failed, read);
	return read;
};

export const useField = <T>(field: Field<T>) => {
	const [latest, setLatest] = useState<
		{ readonly field: Field<T>; readonly state: FieldState<T> } | undefined
	>(undefined);

	useEffect(() => {
		const consumedRead = reads.get(field);
		const unsubscribe = field.subscribe(
			(value) => {
				if (reads.get(field) === consumedRead) {
					reads.delete(field);
				}
				setLatest({ field, state: FieldState.Ready({ value }) });
			},
			(error) => {
				if (reads.get(field) === consumedRead) {
					reads.delete(field);
				}
				const failed = { field, state: FieldState.Failed({ error }) };
				startTransition(() =>
					setLatest((previous) => {
						const stillUnavailable =
							previous?.field === field &&
							isFailed(previous.state) &&
							isUnavailable(previous.state.error) &&
							isUnavailable(error);
						return stillUnavailable ? previous : failed;
					}),
				);
			},
		);
		return unsubscribe;
	}, [field]);

	if (latest?.field === field) {
		return FieldState.$match(latest.state, {
			Ready: ({ value }) => value,
			Failed: (failed) => use(getFailedRead(field, failed)),
		});
	}

	return use(getRead(field));
};
