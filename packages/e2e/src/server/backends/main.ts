import { implementNamespace, loadNamespace } from "@nodecg/server";

import { computedChain } from "../../namespaces/computed-chain/namespace.ts";
import { customRoute } from "../../namespaces/custom-route/namespace.ts";
import { nestedNamespaces } from "../../namespaces/nested-namespaces/namespace.ts";
import { replicantSync } from "../../namespaces/replicant-sync/namespace.ts";
import { vitePages } from "../../namespaces/vite-pages/namespace.ts";
import { mainManifest } from "../../shared/main-manifest.ts";
import { devProvider } from "../fake-auth-provider.ts";
import { cross, fixture } from "../namespaces.ts";
import { reportReady } from "../report-ready.ts";

const main = implementNamespace(mainManifest, {
	children: {
		auth: fixture,
		computedChain,
		crossNamespace: cross,
		customRoute,
		nestedNamespaces,
		replicantSync,
		serverHandles: fixture,
		serviceAccountAuth: fixture,
		vitePages,
	},
});

const root = await loadNamespace(main, {
	authProviders: [devProvider],
	onReady: reportReady,
});

const { mirrorSource, mirror } = root.children.serverHandles.replicant;
mirrorSource.subscribe(async (value) => {
	await mirror.set(value);
});

root.start();
