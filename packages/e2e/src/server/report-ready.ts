import type { ChildProcess } from "node:child_process";
import { on } from "node:events";

import { Effect } from "effect";

export const reportReady = () => {
	process.send?.("ready");
};

export const waitForReady = (child: ChildProcess) =>
	Effect.promise(async (signal) => {
		for await (const [message] of on(child, "message", { signal })) {
			if (message === "ready") {
				return;
			}
		}
	});
