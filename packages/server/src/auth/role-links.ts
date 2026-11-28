import type {
	RoleReference,
	WidestNamespaceManifest,
	WidestNamespaceManifests,
} from "@nodecg/core";
import {
	formatNamespacePath,
	manifestRolesKey,
	type NamespacePath,
	Role,
	RoleName,
	sharedNamespacePath,
} from "@nodecg/internal";
import { Array, Context, HashMap, HashSet, Option } from "effect";

type RoleLinkMap = HashMap.HashMap<Role, HashSet.HashSet<Role>>;

export class RoleLinks extends Context.Service<RoleLinks, RoleLinkMap>()(
	"RoleLinks",
) {}

const resolveLinkedNamespace = (
	namespace: NamespacePath,
	manifest: WidestNamespaceManifest,
	childPath: RoleReference["children"],
) => {
	let currentPath = namespace;
	let currentManifest = manifest;
	for (const key of childPath) {
		const children: WidestNamespaceManifests = currentManifest.children;
		const child = children[key];
		if (typeof child === "undefined") {
			throw new Error(
				`Namespace "${formatNamespacePath(currentPath)}" has no child "${key}" for a role link`,
			);
		}
		currentPath = child.shared
			? sharedNamespacePath(child.namespace)
			: Array.append(currentPath, key);
		currentManifest = child;
	}
	return currentPath;
};

export const resolveRoleLinks = (
	namespace: NamespacePath,
	manifest: WidestNamespaceManifest,
): RoleLinkMap =>
	HashMap.fromIterable(
		Array.map(
			Array.fromIterable(manifest[manifestRolesKey].roles),
			([name, { linkedRoles }]) =>
				[
					Role.make({ namespace, name }),
					HashSet.fromIterable(
						linkedRoles.map((link) =>
							Role.make({
								namespace: resolveLinkedNamespace(
									namespace,
									manifest,
									link.children,
								),
								name: RoleName.make(link.name),
							}),
						),
					),
				] as const,
		),
	);

export const normalizeRoleLinks = (
	namespaceLinks: ReadonlyArray<RoleLinkMap>,
): RoleLinkMap => {
	const links = namespaceLinks.reduce(
		(all, next) => HashMap.union(all, next),
		HashMap.empty<Role, HashSet.HashSet<Role>>(),
	);
	const collectLinkedRoles = (role: Role): HashSet.HashSet<Role> =>
		HashMap.get(links, role).pipe(
			Option.getOrElse(() => HashSet.empty<Role>()),
			(roles) =>
				HashSet.reduce(roles, roles, (collected, linked) =>
					collected.pipe(HashSet.union(collectLinkedRoles(linked))),
				),
		);
	return links.pipe(HashMap.map((_, role) => collectLinkedRoles(role)));
};

export const expandRoleLinks = (roles: Iterable<Role>, links: RoleLinkMap) => {
	const roleSet = HashSet.fromIterable(roles);
	return HashSet.reduce(roleSet, roleSet, (expanded, role) =>
		HashSet.union(
			expanded,
			HashMap.get(links, role).pipe(
				Option.getOrElse(() => HashSet.empty<Role>()),
			),
		),
	);
};
