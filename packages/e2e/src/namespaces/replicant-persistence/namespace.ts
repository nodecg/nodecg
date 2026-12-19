import { implementNamespace } from "@nodecg/server";

import { persistenceManifest } from "./manifest.ts";

export const replicantPersistence = implementNamespace(persistenceManifest, {
	seedReplicant: { live: () => 0, score: () => 0 },
});
