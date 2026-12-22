import { implementNamespace } from "@nodecg/server";

import { timeManifest } from "./manifest.ts";

export const implementTime = () => {
	let timer: NodeJS.Timeout;
	return implementNamespace(timeManifest, {
		seedReplicant: { time: () => Date.now() },
		afterLoad: (ctx) => {
			timer = setInterval(async () => {
				await ctx.replicant.time.set(Math.floor(Date.now() / 1000) * 1000);
			}, 100);
		},
		beforeUnload: () => {
			clearInterval(timer);
		},
	});
};
