import { defineNamespace } from "@nodecg/core";

import { computedChainManifest } from "../namespaces/computed-chain/manifest.ts";
import { customRouteManifest } from "../namespaces/custom-route/manifest.ts";
import { nestedNamespacesManifest } from "../namespaces/nested-namespaces/manifest.ts";
import { replicantSyncManifest } from "../namespaces/replicant-sync/manifest.ts";
import { vitePagesManifest } from "../namespaces/vite-pages/manifest.ts";
import { crossManifest, fixtureManifest } from "./manifests.ts";

export const mainManifest = defineNamespace("e2e-main", {
	children: {
		auth: fixtureManifest,
		computedChain: computedChainManifest,
		crossNamespace: crossManifest,
		customRoute: customRouteManifest,
		nestedNamespaces: nestedNamespacesManifest,
		replicantSync: replicantSyncManifest,
		serverHandles: fixtureManifest,
		serviceAccountAuth: fixtureManifest,
		vitePages: vitePagesManifest,
	},
});
