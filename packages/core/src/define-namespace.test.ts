import { manifestRolesKey, RoleName } from "@nodecg/internal";
import { Result, Schema } from "effect";
import { assert, describe, expect, expectTypeOf, test } from "vitest";
import { z } from "zod";

import { defineNamespace } from "./define-namespace.ts";
import { FieldDecodeError, FieldEncodeError } from "./field-codec.ts";
import { RoleReference } from "./role.ts";

const decodeJsonText = Schema.decodeSync(Schema.fromJsonString(Schema.Json));

describe("defineNamespace", () => {
	describe("runtime", () => {
		test("replicant, computed and topic fields encode/decode round-trip", () => {
			const manifest = defineNamespace("match", {
				replicant: {
					score: {
						schema: Schema.Struct({ left: Schema.FiniteFromString }),
					},
				},
				computed: { title: { schema: z.string().trim() } },
				topic: { count: { schema: Schema.BigIntFromString } },
			});

			expect(manifest.replicant.score.encode({ left: 1 })).toStrictEqual(
				Result.succeed({ left: "1" }),
			);
			expect(manifest.replicant.score.decode({ left: "2" })).toStrictEqual(
				Result.succeed({ left: 2 }),
			);

			expect(manifest.computed.title.encode(" final ")).toStrictEqual(
				Result.succeed("final"),
			);
			expect(manifest.computed.title.decode(" semi ")).toStrictEqual(
				Result.succeed("semi"),
			);

			expect(manifest.topic.count.encode(3n)).toStrictEqual(
				Result.succeed("3"),
			);
			expect(manifest.topic.count.decode("4")).toStrictEqual(
				Result.succeed(4n),
			);
		});

		test("decode surfaces FieldDecodeError on bad wire input", () => {
			const manifest = defineNamespace("match", {
				replicant: { count: { schema: Schema.Finite } },
			});

			const decoded = manifest.replicant.count.decode("nope");

			assert(Result.isFailure(decoded));
			expect(decoded.failure).toBeInstanceOf(FieldDecodeError);
		});

		test("encode and decode refuse an object key every object inherits", () => {
			const manifest = defineNamespace("match", {
				replicant: {
					scores: {
						schema: Schema.Record(Schema.String, Schema.FiniteFromString),
					},
				},
			});

			const encoded = manifest.replicant.scores.encode({
				home: 1,
				toString: 2,
			});
			assert(Result.isFailure(encoded));
			expect(encoded.failure).toBeInstanceOf(FieldEncodeError);
			expect(encoded.failure.cause.message).toBe(
				'Object key "toString" is a name every object inherits',
			);

			const decoded = manifest.replicant.scores.decode(
				decodeJsonText('{"home":"1","__proto__":"2"}'),
			);
			assert(Result.isFailure(decoded));
			expect(decoded.failure).toBeInstanceOf(FieldDecodeError);
			expect(decoded.failure.cause.message).toBe(
				'Object key "__proto__" is a name every object inherits',
			);
		});

		test("rpc request and response encode/decode round-trip independently", () => {
			const manifest = defineNamespace("match", {
				rpc: {
					setScore: {
						schema: {
							request: Schema.FiniteFromString,
							response: z.string().trim(),
						},
					},
				},
			});

			expect(manifest.rpc.setScore.request.encode(1)).toStrictEqual(
				Result.succeed("1"),
			);
			expect(manifest.rpc.setScore.request.decode("2")).toStrictEqual(
				Result.succeed(2),
			);

			expect(manifest.rpc.setScore.response.encode(" done ")).toStrictEqual(
				Result.succeed("done"),
			);
			expect(manifest.rpc.setScore.response.decode(" kept ")).toStrictEqual(
				Result.succeed("kept"),
			);
		});
	});

	describe("principal declarations", () => {
		test("a principal cannot be declared as a named role", () => {
			expect(() =>
				defineNamespace("match", {
					// @ts-expect-error a principal belongs under "principals"
					roles: { everyone: { permission: ["replicant-read"] } },
				}),
			).toThrow(/principal — declare it under "principals"/);
		});

		test("superadmin can be declared nowhere — it is granted, never declared", () => {
			expect(() =>
				defineNamespace("match", {
					// @ts-expect-error superadmin cannot be declared anywhere
					roles: { superadmin: { permission: ["replicant-read"] } },
				}),
			).toThrow(/granted to a user, never declared/);
		});
	});

	describe("names", () => {
		test("rejects a namespace that is not file-safe", () => {
			// @ts-expect-error a dot is not allowed
			expect(() => defineNamespace("show.2", {})).toThrow(
				/Namespace "show.2" must use only A-Z, a-z, 0-9/,
			);
		});

		test("rejects the name shared in any case", () => {
			// @ts-expect-error shared is reserved
			expect(() => defineNamespace("Shared", {})).toThrow(
				'Namespace name "Shared" is reserved',
			);
		});

		test("rejects a replicant name outside the allowed characters", () => {
			expect(() =>
				defineNamespace("show", {
					replicant: {
						// @ts-expect-error a space is not allowed
						"home score": { schema: Schema.FiniteFromString },
					},
				}),
			).toThrow(/"home score" in "show" must use only A-Z, a-z, 0-9/);
		});

		test("rejects replicant names that differ only in case", () => {
			expect(() =>
				defineNamespace("show", {
					replicant: {
						// @ts-expect-error differs from homescore only in case
						homeScore: { schema: Schema.FiniteFromString },
						// @ts-expect-error differs from homeScore only in case
						homescore: { schema: Schema.FiniteFromString },
					},
				}),
			).toThrow('"homescore" in "show" differs from "homeScore" only in case');
		});

		test("rejects a custom route name outside the allowed characters", () => {
			expect(() =>
				defineNamespace("show", {
					customRoute: {
						// @ts-expect-error a slash is not allowed
						"a/b": { get: {} },
					},
				}),
			).toThrow(
				'"a/b" in "show" must use only A-Z, a-z, 0-9, "_" and "-", and not be a Windows device name',
			);
		});

		test("rejects custom route names that differ only in case", () => {
			expect(() =>
				defineNamespace("show", {
					customRoute: {
						// @ts-expect-error differs from Webhook only in case
						webhook: { get: {} },
						// @ts-expect-error differs from webhook only in case
						Webhook: { post: {} },
					},
				}),
			).toThrow('"Webhook" in "show" differs from "webhook" only in case');
		});

		test("rejects a page name outside the allowed characters", () => {
			expect(() =>
				defineNamespace("show", {
					// @ts-expect-error a slash is not allowed
					page: { dashboard: { "a/b": {} } },
				}),
			).toThrow(
				'"a/b" in "show" must use only A-Z, a-z, 0-9, "_" and "-", and not be a Windows device name',
			);
		});

		test("rejects page names that differ only in case", () => {
			expect(() =>
				defineNamespace("show", {
					// @ts-expect-error differs from Panel only in case
					page: { dashboard: { Panel: {}, panel: {} } },
				}),
			).toThrow('"panel" in "show" differs from "Panel" only in case');
		});

		test("rejects an unknown page group", () => {
			expect(() =>
				defineNamespace("show", {
					// @ts-expect-error graphic is not a page group
					page: { dashboard: { panel: {} }, graphic: { overlay: {} } },
				}),
			).toThrow('"graphic" in "show" is not a page group');
		});

		test("rejects a child key outside the allowed characters", () => {
			const assets = defineNamespace("show-assets", {});

			expect(() =>
				defineNamespace("show", {
					children: {
						// @ts-expect-error a dot is not allowed
						"..": assets,
					},
				}),
			).toThrow(
				'".." in "show" must use only A-Z, a-z, 0-9, "_" and "-", and not be a Windows device name',
			);
		});

		test("rejects child keys that differ only in case", () => {
			const assets = defineNamespace("show-assets", {});
			const media = defineNamespace("show-media", {});

			expect(() =>
				defineNamespace("show", {
					children: {
						// @ts-expect-error differs from Media only in case
						media,
						// @ts-expect-error differs from media only in case
						Media: assets,
					},
				}),
			).toThrow('"Media" in "show" differs from "media" only in case');
		});

		test("rejects a custom route method that is not HTTP", () => {
			expect(() =>
				defineNamespace("show", {
					// @ts-expect-error fetch is not an HTTP method
					customRoute: { backup: { fetch: {} } },
				}),
			).toThrow('Custom route "backup" in "show" has unknown method "fetch"');
		});

		test("rejects trace as a custom route method", () => {
			expect(() =>
				defineNamespace("show", {
					// @ts-expect-error trace can't reach a handler
					customRoute: { backup: { trace: {} } },
				}),
			).toThrow('Custom route "backup" in "show" has unknown method "trace"');
		});

		test("types refuse the wildcard beside another custom route method", () => {
			defineNamespace("show", {
				// @ts-expect-error the wildcard stands alone
				customRoute: { backup: { "*": {}, get: {} } },
			});
		});
	});

	describe("custom route permissions", () => {
		test("rejects a role the namespace does not declare", () => {
			expect(() =>
				defineNamespace("match", {
					customRoute: {
						backup: {
							get: {
								// @ts-expect-error ghost is not declared
								permission: { write: { allow: ["ghost"] } },
							},
						},
					},
				}),
			).toThrow('Unknown role "ghost" in customRoute "backup" get write.allow');
		});
	});

	describe("types", () => {
		test("options not specified are hidden", () => {
			const manifest = defineNamespace("match", {
				replicant: {
					count: { schema: Schema.Finite },
				},
			});
			expectTypeOf(manifest.replicant).not.toBeNever();
			expectTypeOf(manifest.computed).toEqualTypeOf({});
			expectTypeOf(manifest.topic).toEqualTypeOf({});
			expectTypeOf(manifest.rpc).toEqualTypeOf({});

			const manifest2 = defineNamespace("match", {
				replicant: {
					count: { schema: Schema.Finite },
				},
				computed: {
					double: { schema: Schema.Finite },
				},
			});
			expectTypeOf(manifest2.replicant).not.toBeNever();
			expectTypeOf(manifest2.computed).not.toBeNever();
			expectTypeOf(manifest2.topic).toEqualTypeOf({});
			expectTypeOf(manifest2.rpc).toEqualTypeOf({});

			const manifest3 = defineNamespace("match", {
				topic: {
					count: { schema: Schema.Finite },
				},
			});
			expectTypeOf(manifest3.replicant).toEqualTypeOf({});
			expectTypeOf(manifest3.computed).toEqualTypeOf({});
			expectTypeOf(manifest3.topic).not.toBeNever();
			expectTypeOf(manifest3.rpc).toEqualTypeOf({});

			const manifest4 = defineNamespace("match", {
				rpc: {
					ping: {
						schema: { request: Schema.String, response: Schema.String },
					},
				},
			});
			expectTypeOf(manifest4.replicant).toEqualTypeOf({});
			expectTypeOf(manifest4.computed).toEqualTypeOf({});
			expectTypeOf(manifest4.topic).toEqualTypeOf({});
			expectTypeOf(manifest4.rpc).not.toBeNever();
		});

		test("decoded type flows into the field codec per group", () => {
			const manifest = defineNamespace("match", {
				replicant: {
					label: {
						schema: Schema.String.check(
							Schema.isNonEmpty(),
							Schema.isTrimmed(),
						),
					},
				},
				computed: {
					winning: {
						schema: Schema.NullOr(Schema.Literals(["left", "right"])),
					},
				},
				topic: { start: { schema: z.boolean() } },
				rpc: {
					setScore: {
						schema: {
							request: Schema.Struct({ home: Schema.Finite }),
							response: Schema.Boolean,
						},
					},
				},
			});

			expectTypeOf(manifest.replicant.label.encode)
				.parameter(0)
				.toEqualTypeOf<string>();
			expectTypeOf(manifest.computed.winning.decode).returns.toEqualTypeOf<
				Result.Result<"left" | "right" | null, FieldDecodeError>
			>();
			expectTypeOf(manifest.topic.start.encode)
				.parameter(0)
				.toEqualTypeOf<boolean>();
			expectTypeOf(manifest.rpc.setScore.request.encode)
				.parameter(0)
				.toEqualTypeOf<{ readonly home: number } | { home: number }>();
			expectTypeOf(manifest.rpc.setScore.response.decode).returns.toEqualTypeOf<
				Result.Result<boolean, FieldDecodeError>
			>();
		});

		test("codec signatures and namespace type", () => {
			const manifest = defineNamespace("match", {
				replicant: { count: { schema: Schema.Finite } },
			});

			expectTypeOf(manifest.namespace).toEqualTypeOf<"match">();
			expectTypeOf(manifest.replicant.count.encode).returns.toEqualTypeOf<
				Result.Result<Schema.Json, FieldEncodeError>
			>();
			expectTypeOf(manifest.replicant.count.decode)
				.parameter(0)
				.toEqualTypeOf<Schema.Json>();
		});

		describe("rejects schemas whose encoded form is not JSON-compatible", () => {
			test("Effect Schema.Date", () => {
				defineNamespace("match", {
					// @ts-expect-error Schema.Date has Encoded=Date, not Schema.Json
					replicant: { when: { schema: Schema.Date } },
				});
			});

			test("Effect Schema.BigInt", () => {
				defineNamespace("match", {
					// @ts-expect-error bigint is not assignable to Schema.Json
					replicant: { count: { schema: Schema.BigInt } },
				});
			});

			test("date", () => {
				defineNamespace("match", {
					// @ts-expect-error a Date is not JSON
					replicant: { startAt: { schema: z.coerce.date() } },
				});
			});

			test("bigint", () => {
				defineNamespace("match", {
					// @ts-expect-error bigint has no JSON form
					replicant: { count: { schema: z.bigint() } },
				});
			});

			test("object holding a Set", () => {
				defineNamespace("match", {
					replicant: {
						// @ts-expect-error Set has no JSON form
						tags: { schema: z.object({ names: z.set(z.string()) }) },
					},
				});
			});

			test("object holding unknown beside a bigint", () => {
				defineNamespace("match", {
					replicant: {
						data: {
							// @ts-expect-error bigint has no JSON form
							schema: z.object({ data: z.unknown(), count: z.bigint() }),
						},
					},
				});
			});

			test("interface holding a bigint", () => {
				interface Tally {
					count: bigint;
				}

				defineNamespace("match", {
					// @ts-expect-error bigint has no JSON form
					replicant: { tally: { schema: z.custom<Tally>() } },
				});
			});

			test("rpc request", () => {
				defineNamespace("match", {
					rpc: {
						start: {
							schema: {
								// @ts-expect-error DurationFromNanos encodes to bigint
								request: Schema.Struct({ startTime: Schema.DurationFromNanos }),
								response: Schema.Null,
							},
						},
					},
				});
			});

			test("rpc response", () => {
				defineNamespace("match", {
					rpc: {
						start: {
							schema: {
								request: Schema.Null,
								// @ts-expect-error Schema.Date has Encoded=Date, not Schema.Json
								response: Schema.Date,
							},
						},
					},
				});
			});
		});

		test("accepts a schema whose value is an interface", () => {
			interface Score {
				readonly left: number;
				readonly history: ReadonlyArray<Score>;
			}

			const manifest = defineNamespace("match", {
				replicant: { score: { schema: z.custom<Score>() } },
			});

			expectTypeOf(manifest.replicant.score.decode).returns.toEqualTypeOf<
				Result.Result<Score, FieldDecodeError>
			>();
		});

		test("accepts a schema that reads another type than its value", () => {
			const manifest = defineNamespace("match", {
				replicant: {
					length: { schema: z.string().transform((text) => text.length) },
				},
			});

			expectTypeOf(manifest.replicant.length.decode).returns.toEqualTypeOf<
				Result.Result<number, FieldDecodeError>
			>();
		});

		test("accepts unknown, any and never schemas", () => {
			const manifest = defineNamespace("match", {
				replicant: {
					anything: { schema: z.unknown() },
					raw: { schema: z.any() },
					nothing: { schema: z.never() },
					nested: { schema: z.object({ data: z.unknown(), raw: z.any() }) },
				},
			});

			expectTypeOf(manifest.replicant.anything.decode).returns.toEqualTypeOf<
				Result.Result<unknown, FieldDecodeError>
			>();
			expectTypeOf(manifest.replicant.raw.decode).returns.toEqualTypeOf<
				Result.Result<any, FieldDecodeError>
			>();
			expectTypeOf(manifest.replicant.nothing.decode).returns.toEqualTypeOf<
				Result.Result<never, FieldDecodeError>
			>();
			expectTypeOf(manifest.replicant.nested.decode).returns.toEqualTypeOf<
				Result.Result<{ data: unknown; raw: any }, FieldDecodeError>
			>();
		});

		describe("permission tokens restricted to declared roles", () => {
			test("accepts declared roles in allow/deny and principals as slots", () => {
				const manifest = defineNamespace("match", {
					roles: { judge: { permission: ["replicant-read"] } },
					replicant: {
						score: {
							schema: Schema.Finite,
							permission: {
								read: { allow: ["judge"], everyone: "allow" },
								write: { allow: [], member: "allow" },
							},
						},
					},
				});

				expect(manifest.replicant.score.permission).toEqual({
					read: { allow: ["judge"], everyone: "allow" },
					write: { allow: [], member: "allow" },
				});
			});

			test("rejects a rule targeting an undeniable principal", () => {
				for (const principal of ["admin", "server"]) {
					const permission = { read: { [principal]: "deny" } };
					expect(() =>
						defineNamespace("match", {
							replicant: { score: { schema: Schema.Finite, permission } },
						}),
					).toThrow(
						new RegExp(
							`Undeniable principal "${principal}" in replicant "score" read`,
						),
					);
				}
			});

			test("rejects a principal name as an allow token — principals are slots", () => {
				expect(() =>
					defineNamespace("match", {
						roles: { judge: { permission: ["replicant-read"] } },
						replicant: {
							score: {
								schema: Schema.Finite,
								// @ts-expect-error "everyone" is a slot, not an allow token
								permission: { read: { allow: ["everyone"] } },
							},
						},
					}),
				).toThrow(/Unknown role "everyone" in replicant "score" read\.allow/);
			});

			test("rejects a misspelled principal slot", () => {
				defineNamespace("match", {
					replicant: {
						score: {
							schema: Schema.Finite,
							// @ts-expect-error "evryone" is not a principal slot
							permission: { read: { evryone: "allow" } },
						},
					},
				});
			});

			test("rejects an unknown token in allow or deny", () => {
				expect(() =>
					defineNamespace("match", {
						roles: { judge: { permission: ["replicant-read"] } },
						replicant: {
							score: {
								schema: Schema.Finite,
								// @ts-expect-error "viewer" is neither a declared nor a reserved role
								permission: { read: { allow: ["viewer"] } },
							},
						},
					}),
				).toThrow(/Unknown role "viewer" in replicant "score" read\.allow/);

				expect(() =>
					defineNamespace("match", {
						roles: { judge: { permission: ["replicant-read"] } },
						replicant: {
							score: {
								schema: Schema.Finite,
								// @ts-expect-error "vewer" is a typo, not a known role
								permission: { read: { deny: ["vewer"] } },
							},
						},
					}),
				).toThrow(/Unknown role "vewer" in replicant "score" read\.deny/);
			});
		});
	});

	test("keeps its declared children", () => {
		const assets = defineNamespace("show-assets", {});
		const show = defineNamespace("show", { children: { assets } });

		expect(show.children).toStrictEqual({ assets });
	});

	describe("role links", () => {
		const assets = defineNamespace("show-assets", {
			roles: { uploader: { permission: ["rpc-call"] } },
		});

		test("exposes the declared role names", () => {
			expect(assets.roles).toStrictEqual(new Set(["uploader"]));
			expectTypeOf(assets.roles).toEqualTypeOf<ReadonlySet<"uploader">>();
		});

		test("links a role to the child roles it lists", () => {
			const show = defineNamespace("show", {
				roles: {
					operator: {
						permission: [],
						linkRoles: (children) => [children.assets.roles.uploader],
					},
				},
				children: { assets },
			});

			expect(
				show[manifestRolesKey].roles.get(RoleName.make("operator"))
					?.linkedRoles,
			).toStrictEqual([{ children: ["assets"], name: "uploader" }]);
		});

		test("links a role to a grandchild role", () => {
			const archive = defineNamespace("show-archive", {
				roles: { archiver: { permission: ["rpc-call"] } },
			});
			const media = defineNamespace("show-media", {
				children: { archive },
			});
			const show = defineNamespace("show", {
				roles: {
					operator: {
						permission: [],
						linkRoles: (children) => [
							children.media.children.archive.roles.archiver,
						],
					},
				},
				children: { media },
			});

			expect(
				show[manifestRolesKey].roles.get(RoleName.make("operator"))
					?.linkedRoles,
			).toStrictEqual([{ children: ["media", "archive"], name: "archiver" }]);
		});

		test("refuses a role reference built by hand", () => {
			defineNamespace("show", {
				roles: {
					operator: {
						permission: [],
						// @ts-expect-error a plain object lacks the brand
						linkRoles: () => [{ children: ["assets"], name: "uploader" }],
					},
				},
				children: { assets },
			});
		});

		test("rejects a role of a namespace that is not a descendant", () => {
			expect(() =>
				defineNamespace("show", {
					roles: {
						operator: {
							permission: [],
							linkRoles: () => [
								RoleReference.make({ children: ["media"], name: "player" }),
							],
						},
					},
					children: { assets },
				}),
			).toThrow(
				'Role "operator" links to unknown role "player" of child "media"',
			);
			expect(() =>
				defineNamespace("show", {
					roles: {
						operator: {
							permission: [],
							linkRoles: () => [
								RoleReference.make({
									children: ["assets", "archive"],
									name: "archiver",
								}),
							],
						},
					},
					children: { assets },
				}),
			).toThrow(
				'Role "operator" links to unknown role "archiver" of child "assets/archive"',
			);
		});

		test("rejects a role the descendant does not declare", () => {
			expect(() =>
				defineNamespace("show", {
					roles: {
						operator: {
							permission: [],
							linkRoles: () => [
								RoleReference.make({ children: ["assets"], name: "server" }),
							],
						},
					},
					children: { assets },
				}),
			).toThrow(
				'Role "operator" links to unknown role "server" of child "assets"',
			);
		});
	});
});
