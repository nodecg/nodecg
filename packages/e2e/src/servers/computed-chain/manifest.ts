import { defineNamespace } from "@nodecg/core";

import { chainManifest, crossManifest } from "../../shared/manifests.ts";

export const computedChainManifest = defineNamespace("e2e-computed-chain", {
	children: { chain: chainManifest, cross: crossManifest },
});
