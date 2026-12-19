import { loadNamespace } from "@nodecg/server";

import { replicantPersistence } from "../../namespaces/replicant-persistence/namespace.ts";
import { reportReady } from "../report-ready.ts";

const root = await loadNamespace(replicantPersistence, {
	onReady: reportReady,
});

root.start();
