import { Option, Schema } from "effect";
import { describe, expect, test } from "vitest";

import { FrontendPathFromString } from "./frontend-path.ts";

const decode = Schema.decodeOption(FrontendPathFromString);
const encode = Schema.encodeOption(FrontendPathFromString);

describe("FrontendPathFromString", () => {
	const paths = [
		{ path: "/namespaces/root", value: { namespace: ["root"], rest: [] } },
		{ path: "/namespaces/root/", value: { namespace: ["root"], rest: [""] } },
		{
			path: "/namespaces/root.child/dashboard/panel.html",
			value: {
				namespace: ["root", "child"],
				rest: ["dashboard", "panel.html"],
			},
		},
		{
			path: "/namespaces/root.child/dashboard/settings/42",
			value: {
				namespace: ["root", "child"],
				rest: ["dashboard", "settings", "42"],
			},
		},
	] as const;

	test.each(paths)("decodes $path", ({ path, value }) => {
		expect(decode(path)).toEqual(Option.some(value));
	});

	test.each(paths)("encodes back to $path", ({ path, value }) => {
		expect(encode(value)).toEqual(Option.some(path));
	});

	test.each([
		"",
		"/",
		"/namespaces",
		"/namespaces/",
		"/namespaces/root..child/",
		"/custom/namespaces/root/hello",
		"/../namespaces/root/dashboard/panel.html",
	])("refuses %s", (path) => {
		expect(decode(path)).toEqual(Option.none());
	});
});
