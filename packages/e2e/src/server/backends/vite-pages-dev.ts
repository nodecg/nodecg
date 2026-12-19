import { loadNamespace } from "@nodecg/server";

import { vitePagesDev } from "../../namespaces/vite-pages-dev/namespace.ts";
import { reportReady } from "../report-ready.ts";

const root = await loadNamespace(vitePagesDev, { onReady: reportReady });

root.start();
