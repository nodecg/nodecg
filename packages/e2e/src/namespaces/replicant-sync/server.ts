import { implementNamespace, loadNamespace } from "@nodecg/server";

import { devProvider } from "../../server/fake-auth-provider.ts";
import { fixture, library } from "../../server/namespaces.ts";
import { reportReady } from "../../server/report-ready.ts";
import { replicantSyncManifest } from "./manifest.ts";

const replicantSync = implementNamespace(replicantSyncManifest, {
	children: { fixture, library },
});

const loaded = await loadNamespace(replicantSync, {
	authProviders: [devProvider],
	onReady: reportReady,
});

loaded.start();
