import { loadNamespace } from "@nodecg/server";

import { devProvider } from "../../server/fake-auth-provider.ts";
import { fixture } from "../../server/namespaces.ts";
import { reportReady } from "../../server/report-ready.ts";

const loaded = await loadNamespace(fixture, {
	authProviders: [devProvider],
	onReady: reportReady,
});

loaded.start();
