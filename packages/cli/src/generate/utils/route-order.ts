/**
 * Where a new v5 route goes. The first route that matches answers, and
 * `createApp()` refuses to start with one nothing can reach (EXP1009): so
 * `/users/me` is listed before `/users/:id`.
 */

import fs from "node:fs";
import * as nodePath from "node:path";
import { covers } from "../../utils/route-covers";
import { listedModules, namesInCreateApp } from "../../utils/v5-wiring";
import type { Project, V5Route } from "./free-name";

export type NewRoute = {
	method: string;
	path: string;
	/** The class that has it. */
	entry: string;
	/** The files the command writes: their routes are replaced. */
	writes: Array<string>;
	/** The module that lists it, if the command knows one. */
	module?: { name: string; isNew: boolean };
};

/** Nothing said: at the end of its list. */
export type Place = {
	/** What it has to be listed before: in its module, or a new module in the app. */
	before?: string;
	/** Why no place in its module works, and what to do first. */
	refuse?: string;
	/** What to look at by hand: the order cannot be read here. */
	note?: string;
};

const takes = (first: V5Route, method: string, path: string): string =>
	`${method} ${first.path} in ${first.file} takes every request for ${method} ${path}`;

export function placeOf(
	project: Project,
	route: NewRoute,
	appFile: string,
): Place {
	const own = new Set(route.writes.map((file) => nodePath.resolve(file)));
	const others = project.routes.filter(
		(one) =>
			one.method === route.method && !own.has(nodePath.resolve(one.file)),
	);
	const hiders = others.filter((one) => covers(one.path, route.path));
	const hidden = others.filter((one) => covers(route.path, one.path));
	if (hiders.length + hidden.length === 0) return {};

	const by = (one: V5Route, first: string, second: string): string =>
		`List ${first} before ${second}: ${
			hiders.includes(one)
				? takes(one, route.method, route.path)
				: `${route.method} ${route.path} takes every request for ${one.method} ${one.path} in ${one.file}`
		}, and the application does not start with a route nothing can reach (EXP1009).`;
	const pair = (
		one: V5Route,
		ofNew: string,
		ofOld: string,
	): [string, string] =>
		hiders.includes(one) ? [ofNew, ofOld] : [ofOld, ofNew];
	const byHand = (one: V5Route): Place => ({
		note: by(one, ...pair(one, route.entry, one.name)),
	});

	const { module } = route;
	if (!module) return byHand([...hiders, ...hidden][0]);

	const modules = new Map<string, Array<string>>();
	for (const file of project.files)
		for (const { name, entries } of listedModules(
			fs.readFileSync(file, "utf8"),
		))
			modules.set(name, entries);
	const inApp = fs.existsSync(appFile)
		? namesInCreateApp(fs.readFileSync(appFile, "utf8"))
		: [];
	const moduleOf = (one: V5Route): string | undefined =>
		[...modules].find(([, entries]) => entries.includes(one.name))?.[0];

	/** The names it has to come before, in the list it is added to. */
	const later = new Set<string>();
	const list = module.isNew ? inApp : (modules.get(module.name) ?? []);
	for (const one of [...hiders, ...hidden]) {
		const isHider = hiders.includes(one);
		const other = moduleOf(one);
		if (!module.isNew && other === module.name) {
			if (isHider) later.add(one.name);
			continue;
		}
		const at = other === undefined ? -1 : inApp.indexOf(other);
		if (other === undefined || at < 0) return byHand(one);
		if (module.isNew) {
			if (isHider) later.add(other);
			continue;
		}
		const mine = inApp.indexOf(module.name);
		if (mine < 0) return byHand(one);
		if (isHider ? mine < at : at < mine) continue;
		return {
			refuse: `${by(one, ...pair(one, module.name, other)).replace(
				": ",
				` in ${appFile} first: `,
			)} Nothing was written.`,
		};
	}
	const before = list.find((name) => later.has(name));
	const at = list.indexOf(route.entry);
	// It is listed already, by an earlier run with another method.
	return at >= 0 && before !== undefined && list.indexOf(before) < at
		? byHand(hiders.find(({ name }) => name === before) ?? hiders[0])
		: { before };
}
