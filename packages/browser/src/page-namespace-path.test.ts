import { testLayer } from "@nodecg-private/test-utils";
import { baseUrlCookieName } from "@nodecg/internal";
import { Effect, Path } from "effect";
import { afterEach, beforeEach, describe, expect } from "vitest";

import { getPageNamespacePath } from "./page-namespace-path.ts";

const testPath = testLayer(Path.layer);
const testUrl = location.href;

beforeEach(() => {
	document.cookie = `${baseUrlCookieName}=%2Fsub; Path=/`;
});
afterEach(() => {
	history.replaceState(null, "", testUrl);
	document.cookie = `${baseUrlCookieName}=; Max-Age=0; Path=/`;
});

describe("getPageNamespacePath", () => {
	for (const [url, namespacePath] of [
		["/sub/namespaces/root/dashboard/panel.html", ["root"]],
		["/sub/namespaces/root.child/graphics/banner.html", ["root", "child"]],
		["/sub/namespaces/root.child/settings/42?tab=1#top", ["root", "child"]],
	] as const) {
		testPath(
			`reads the namespace path from ${url}`,
			Effect.gen(function* () {
				history.replaceState(null, "", url);

				expect(yield* getPageNamespacePath).toEqual(namespacePath);
			}),
		);
	}

	testPath(
		"reads the namespace path without a base URL cookie",
		Effect.gen(function* () {
			document.cookie = `${baseUrlCookieName}=; Max-Age=0; Path=/`;
			history.replaceState(null, "", "/namespaces/root/dashboard/panel.html");

			expect(yield* getPageNamespacePath).toEqual(["root"]);
		}),
	);

	testPath(
		"rejects a URL outside /namespaces",
		Effect.gen(function* () {
			history.replaceState(null, "", "/sub/other/panel.html");

			expect(yield* Effect.flip(getPageNamespacePath)).toMatchObject({
				_tag: "UnknownPageNamespace",
				url: `${location.origin}/sub/other/panel.html`,
			});
		}),
	);

	testPath(
		"rejects a URL outside the base path",
		Effect.gen(function* () {
			history.replaceState(null, "", "/namespaces/root/panel.html");

			expect(yield* Effect.flip(getPageNamespacePath)).toMatchObject({
				_tag: "UnknownPageNamespace",
				url: `${location.origin}/namespaces/root/panel.html`,
			});
		}),
	);
});
