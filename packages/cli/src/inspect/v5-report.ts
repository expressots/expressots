/**
 * `inspect` in a v5 project: the application's `describe()`, printed for
 * a person. `--json` prints `describe()` itself, unchanged.
 */

import { type V4Half, v4Rows } from "./v4-routes";

/** The parts of `describe()` the report prints. */
export interface V5Description {
	routes: Array<{
		method: string;
		path: string;
		controller: string;
		handler: string;
		validates: Array<string>;
		guards: Array<string>;
		interceptors: Array<string>;
		public: boolean;
	}>;
	providers: Array<{ token: string; scope: string; module: string }>;
	modules: Array<{
		name: string;
		controllers: Array<string>;
		providers: Array<string>;
		imports: Array<string>;
	}>;
	listeners: Array<{ event: string; listener: string; priority: number }>;
	middleware: Array<string>;
	authenticator?: string;
}

function table(rows: Array<Array<string>>): Array<string> {
	const widths = rows[0]?.map((_, column) =>
		Math.max(...rows.map((row) => row[column].length)),
	);
	return rows.map(
		(row) =>
			"  " +
			row
				.map((cell, column) =>
					column === row.length - 1
						? cell
						: cell.padEnd(widths?.[column] ?? 0),
				)
				.join("  ")
				.trimEnd(),
	);
}

/** The report, one line per route, provider, module and listener. */
export function formatV5Report(d: V5Description, v4?: V4Half): Array<string> {
	// What a request meets, not the mark: `public: true` turns off only the
	// application's guards, and a route without any guard needs no mark.
	const open = d.routes.filter((route) => !route.guards.length).length;
	const lines = [
		`Routes${v4 ? " on v5" : ""} (${d.routes.length}, ${open} public)`,
	];
	lines.push(
		...table(
			d.routes.map((route) => [
				route.method,
				route.path,
				`${route.controller}.${route.handler}`,
				[
					route.validates.join(", "),
					route.guards.join(", ") || "public",
					route.interceptors.join(", "),
				]
					.filter(Boolean)
					.join(" · "),
			]),
		),
	);
	if (v4?.routes) {
		lines.push(`Routes on v4 (${v4.routes.length}), asked after v5's`);
		lines.push(...table(v4Rows(v4)));
	}
	if (v4?.notCovered) lines.push(v4.notCovered);
	lines.push(`Providers${v4 ? " on v5" : ""} (${d.providers.length})`);
	lines.push(
		...table(
			d.providers.map((provider) => [
				provider.token,
				provider.scope,
				provider.module,
			]),
		),
	);
	// A module that only combines others (createApp([...]) makes one) is
	// left out.
	const modules = d.modules.filter(
		(m) =>
			m.controllers.length > 0 ||
			m.providers.length > 0 ||
			m.imports.length === 0,
	);
	lines.push(`Modules${v4 ? " on v5" : ""} (${modules.length})`);
	lines.push(
		...table(
			modules.map((module) => [
				module.name,
				[...module.controllers, ...module.providers].join(", "),
			]),
		),
	);
	if (d.listeners.length) {
		lines.push("Events");
		lines.push(
			...d.listeners.map(
				(l) => `  ${l.event} -> ${l.listener} (${l.priority})`,
			),
		);
	}
	if (d.authenticator) lines.push(`Authenticator: ${d.authenticator}`);
	if (d.middleware.length) {
		lines.push(`Middleware: ${d.middleware.join(", ")}`);
	}
	return lines;
}
