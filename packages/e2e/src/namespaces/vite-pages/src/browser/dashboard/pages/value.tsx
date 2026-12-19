import { loadNamespace } from "@nodecg/browser";

import { pagesManifest } from "../../../../manifest.ts";

const namespace = await loadNamespace(pagesManifest);
const value = await namespace.replicant.value.get();

export default function Value() {
	return <h1>{value}</h1>;
}
