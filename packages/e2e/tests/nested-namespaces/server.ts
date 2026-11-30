import { implementNamespace, loadNamespace } from "@nodecg/server";

import { devProvider } from "../../src/server/fake-auth-provider.ts";
import { reportReady } from "../../src/server/report-ready.ts";
import {
	nestAssetsManifest,
	nestFirstManifest,
	nestManifest,
	nestSecondManifest,
	nestTimeManifest,
} from "./manifest.ts";

const time = implementNamespace(nestTimeManifest, {
	seedReplicant: { value: () => 0 },
	frontend: { dir: [import.meta.resolve("./frontend")] },
});

const nest = implementNamespace(nestManifest, {
	children: {
		assets: implementNamespace(nestAssetsManifest, {
			seedReplicant: { files: () => 4, uploads: () => 0 },
		}),
		first: implementNamespace(nestFirstManifest, { children: { clock: time } }),
		second: implementNamespace(nestSecondManifest, { children: { time } }),
	},
});

const loaded = await loadNamespace(nest, {
	authProviders: [devProvider],
	onReady: reportReady,
});

loaded.start();
