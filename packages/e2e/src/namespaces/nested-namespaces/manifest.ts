import { defineNamespace, definePages } from "@nodecg/core";
import { Schema } from "effect";

export const nestAssetsManifest = defineNamespace("e2e-nest-assets", {
	roles: {
		uploader: { permission: ["replicant-write"] },
	},
	replicant: {
		files: {
			schema: Schema.Finite,
			permission: { read: { everyone: "allow" } },
		},
		uploads: {
			schema: Schema.Finite,
			permission: { read: { everyone: "allow" } },
		},
	},
});

export const nestTimeManifest = defineNamespace("e2e-nest-time", {
	shared: true,
	page: definePages({ dashboard: { time: {}, absent: {} } }),
	replicant: {
		value: {
			schema: Schema.Finite,
			permission: {
				read: { everyone: "allow" },
				write: { everyone: "allow" },
			},
		},
	},
});

export const nestFirstManifest = defineNamespace("e2e-nest-first", {
	children: { clock: nestTimeManifest },
});

export const nestSecondManifest = defineNamespace("e2e-nest-second", {
	children: { time: nestTimeManifest },
});

export const nestedNamespacesManifest = defineNamespace("e2e-nest", {
	roles: {
		operator: {
			permission: [],
			linkRoles: (children) => [children.assets.roles.uploader],
		},
		viewer: { permission: [] },
	},
	children: {
		assets: nestAssetsManifest,
		first: nestFirstManifest,
		second: nestSecondManifest,
	},
});
