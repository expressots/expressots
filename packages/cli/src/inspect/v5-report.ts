/**
 * `inspect` in a v5 project: the application's `describe()`, printed for
 * a person. `--json` prints `describe()` itself, unchanged.
 */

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
export function formatV5Report(d: V5Description): Array<string> {
	const open = d.routes.filter((route) => route.public).length;
	const lines = [`Routes (${d.routes.length}, ${open} public)`];
	lines.push(
		...table(
			d.routes.map((route) => [
				route.method,
				route.path,
				`${route.controller}.${route.handler}`,
				[
					route.validates.join(", "),
					route.public ? "public" : route.guards.join(", "),
					route.interceptors.join(", "),
				]
					.filter(Boolean)
					.join(" · "),
			]),
		),
	);
	lines.push(`Providers (${d.providers.length})`);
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
	lines.push(`Modules (${modules.length})`);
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
