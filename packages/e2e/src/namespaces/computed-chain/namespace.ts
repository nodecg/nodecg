import { implementNamespace } from "@nodecg/server";

import { chain, cross } from "../../server/namespaces.ts";
import { computedChainManifest } from "./manifest.ts";

export const computedChain = implementNamespace(computedChainManifest, {
	children: { chain, cross },
});
