/**
 * The routes of an application on v5, and who gets into them, as far as the
 * code says it: modules moved by an earlier run, and those written by hand.
 * What it cannot read it names, so that no route goes without a word.
 */

import type TS from "typescript";
import { joinPath, short } from "./class-rules";
import type { Class } from "./classes";
import type { Project } from "./project";

/** Who gets into a route, as its options and its controller's say. */
interface Access {
	/** Guards of its own, besides the application's. */
	isGuarded: boolean;
	asksRole: boolean;
	isPublic: boolean;
	/** Some of it is not written out. */
	isUnread: boolean;
}

export interface V5Routes {
	/** `GET /api/files`, for each that asks for a caller or may. */
	closed: Array<string>;
	/** What could not be read, with its module and place. */
	unread: Array<string>;
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/** The routes that ask for a caller. A `public: true` one with no guard is open to all, as it says. */
export function closedV5Routes(
	p: Project,
	modules: TS.Expression,
	application: {
		prefix: string;
		/** Whether it has guards for every route, or may have. */
		isGuarded: boolean;
		asksRole: boolean;
	},
): V5Routes {
	const { ts } = p;
	const closed = new Set<string>();
	const unread = new Set<string>();

	const missed = (module: string, node: TS.Node, what: string): void => {
		const { file, line } = p.place(node);
		unread.add(`${what} (${module}, ${file}:${line})`);
	};
	/** What a name stands for, through any number of `const`s. */
	const valueOf = (node: TS.Expression): TS.Expression => {
		let value = p.valueOf(node);
		for (let step = 0; step < 9; step++) {
			const next = p.valueOf(value);
			if (next === value) break;
			value = next;
		}
		return value;
	};
	const calls = (node: TS.Node, ...names: Array<string>): boolean => {
		if (!ts.isCallExpression(node)) return false;
		const origin = p.origin(node.expression);
		return origin?.api === "v5" && names.includes(origin.name);
	};
	/** The items of a list, through spreads, names and both sides of a condition. */
	const each = (
		node: TS.Expression,
		visit: (item: TS.Expression, value: TS.Expression) => void,
	): void => {
		const value = valueOf(node);
		if (ts.isConditionalExpression(value)) {
			each(value.whenTrue, visit);
			each(value.whenFalse, visit);
		} else if (ts.isArrayLiteralExpression(value))
			for (const item of value.elements)
				each(ts.isSpreadElement(item) ? item.expression : item, visit);
		else visit(node, value);
	};

	const access = (options: TS.Expression | undefined): Access => {
		const found = {
			isGuarded: false,
			asksRole: false,
			isPublic: false,
			isUnread: false,
		};
		if (!options) return found;
		const value = valueOf(options);
		if (!ts.isObjectLiteralExpression(value))
			return { ...found, isUnread: true };
		for (const property of value.properties) {
			const name =
				property.name && !ts.isComputedPropertyName(property.name)
					? property.name.text
					: undefined;
			if (name !== undefined && name !== "guards" && name !== "public")
				continue;
			if (!name || !ts.isPropertyAssignment(property))
				found.isUnread = true;
			else if (name === "public") {
				const is = p.literal(property.initializer);
				found.isPublic = is === true;
				if (typeof is !== "boolean") found.isUnread = true;
			} else
				each(property.initializer, (_, guard) => {
					found.isGuarded = true;
					if (calls(guard, "requireRoles")) found.asksRole = true;
					// A list from elsewhere. One guard is a call or a class.
					else if (
						!calls(guard, "requireAuth") &&
						!p.classOf(guard) &&
						!ts.isNewExpression(guard) &&
						!ts.isObjectLiteralExpression(guard)
					)
						found.isUnread = true;
				});
		}
		return found;
	};

	const controller = (
		module: string,
		owner: Class,
		args: ReadonlyArray<TS.Expression>,
	): void => {
		const name = p.name(owner);
		const base = p.literal(args[0]);
		const all = access(args[1]);
		if (typeof base !== "string")
			missed(module, owner, `the path of ${name}`);
		if (all.isUnread) missed(module, owner, `the guards of ${name}`);
		for (const member of owner.members) {
			const handler = `${name}.${member.name?.getText()}`;
			const decorators = p.decorators(member);
			const routes = decorators.filter(
				({ origin }) => origin.api === "v5" && METHODS.has(origin.name),
			);
			const [other] = p
				.allDecorators(member)
				.filter((one) => !decorators.some(({ node }) => node === one));
			// It may be a route decorator with another name around it.
			if (routes.length === 0 && other)
				missed(
					module,
					other,
					`whether \`${short(other.getText())}\` makes ${handler} a route`,
				);
			for (const { node, origin, args } of routes) {
				const path = p.literal(args[0]);
				const own = access(args[1]);
				const isGuarded = own.isGuarded || all.isGuarded;
				const isUnread = own.isUnread || all.isUnread;
				if (
					!isGuarded &&
					!isUnread &&
					(own.isPublic || !application.isGuarded)
				)
					continue;
				if (typeof path !== "string")
					missed(module, node, `the path of ${handler}`);
				if (typeof path !== "string" || typeof base !== "string")
					continue;
				const route = `${origin.name} ${joinPath(application.prefix, base, path)}`;
				const asksRole =
					own.asksRole ||
					all.asksRole ||
					(application.asksRole && !own.isPublic && !own.isUnread);
				closed.add(asksRole ? `${route} (only with its role)` : route);
				if (own.isUnread)
					missed(module, node, `the guards of ${route}`);
			}
		}
	};

	const entry = (
		module: string,
		item: TS.Expression,
		value: TS.Expression,
	): void => {
		// A provider has no routes.
		if (
			ts.isObjectLiteralExpression(value) &&
			value.properties.some((one) => one.name?.getText() === "provide")
		)
			return;
		const owner = p.classOf(value);
		const [made] = owner
			? p
					.decorators(owner)
					.filter(
						({ origin }) =>
							origin.api === "v5" && origin.name === "controller",
					)
			: [];
		if (owner && made) return controller(module, owner, made.args);
		const hasRoutes = owner?.members.some((member) =>
			p
				.decorators(member)
				.some(
					({ origin }) =>
						origin.api === "v5" && METHODS.has(origin.name),
				),
		);
		if (!owner || hasRoutes)
			missed(
				module,
				owner ?? item,
				`the routes of \`${short(item.getText())}\``,
			);
	};

	const visit = (item: TS.Expression, value: TS.Expression): void => {
		const module = ts.isIdentifier(item)
			? item.text
			: short(item.getText());
		if (calls(value, "combineModules"))
			for (const one of (value as TS.CallExpression).arguments)
				each(ts.isSpreadElement(one) ? one.expression : one, visit);
		else if (calls(value, "createModule")) {
			const [list] = (value as TS.CallExpression).arguments;
			if (list) each(list, (one, its) => entry(module, one, its));
		} else missed(module, item, "its routes");
	};
	each(modules, visit);
	return { closed: [...closed], unread: [...unread] };
}
