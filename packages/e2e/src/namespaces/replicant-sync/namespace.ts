import { implementNamespace } from "@nodecg/server";

import { fixture, library } from "../../server/namespaces.ts";
import { replicantSyncManifest } from "./manifest.ts";

export const replicantSync = implementNamespace(replicantSyncManifest, {
	children: { fixture, library },
});
