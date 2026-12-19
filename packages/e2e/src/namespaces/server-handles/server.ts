import { loadNamespace } from "@nodecg/server";

import { fixture } from "../../server/namespaces.ts";
import { reportReady } from "../../server/report-ready.ts";

const loaded = await loadNamespace(fixture, { onReady: reportReady });

const { mirrorSource, mirror } = loaded.replicant;
mirrorSource.subscribe(async (value) => {
	await mirror.set(value);
});

loaded.start();
