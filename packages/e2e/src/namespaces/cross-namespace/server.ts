import { loadNamespace } from "@nodecg/server";

import { cross } from "../../server/namespaces.ts";
import { reportReady } from "../../server/report-ready.ts";

const loaded = await loadNamespace(cross, { onReady: reportReady });

loaded.start();
