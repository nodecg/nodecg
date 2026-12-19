import { implementNamespace } from "@nodecg/server";

import {
	nestAssetsManifest,
	nestFirstManifest,
	nestedNamespacesManifest,
	nestSecondManifest,
	nestTimeManifest,
} from "./manifest.ts";

const time = implementNamespace(nestTimeManifest, {
	seedReplicant: { value: () => 0 },
	frontend: { dir: [import.meta.resolve("./frontend")] },
});

export const nestedNamespaces = implementNamespace(nestedNamespacesManifest, {
	children: {
		assets: implementNamespace(nestAssetsManifest, {
			seedReplicant: { files: () => 4, uploads: () => 0 },
		}),
		first: implementNamespace(nestFirstManifest, { children: { clock: time } }),
		second: implementNamespace(nestSecondManifest, { children: { time } }),
	},
});
