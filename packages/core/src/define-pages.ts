import type {
	NestedCaseClashingKeys,
	NestedUnsafeNameKeys,
	PageGroup,
	UnknownPageGroupKeys,
} from "@nodecg/internal";

export type PageOptions = Readonly<Record<string, never>>;

export type WidestPages = {
	readonly [G in PageGroup]?: Readonly<Record<string, PageOptions>>;
};

export function definePages<List extends WidestPages>(
	list: List &
		UnknownPageGroupKeys<List> &
		NestedUnsafeNameKeys<List> &
		NestedCaseClashingKeys<List>,
): List {
	return list;
}
