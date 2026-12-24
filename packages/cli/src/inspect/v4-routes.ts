/**
 * The v4 half of `inspect` in a project on both versions: the routes a check
 * run of v4's application registered, and which of them v5 answers first.
 */

import type { CheckFailure, CheckOutcome, V4Route } from "../check/run-check";

/** What `inspect --json` has under `v4`. */
export interface V4Half {
	routes?: Array<V4Route & { answeredBy?: Array<string> }>;
	/** Why there are none to list. */
	notCovered?: string;
	error?: CheckFailure;
}

type Asked = Pick<V4Route, "method" | "path">;

/**
 * The v5 routes that answer what a v4 route has: `serve()` asks v5 first.
 * One of the same method and path, or a wider one, as `/users/:id` for
 * `/users/export`. For v4's `ALL`, every method v5 has there.
 */
function answeredBy(
	{ method, path }: Asked,
	v5: ReadonlyArray<Asked>,
	covers: (path: string, other: string) => boolean,
): Array<string> {
	const found = v5
		.filter(
			(one) =>
				(method === "ALL" ||
					one.method === method ||
					(one.method === "GET" && method === "HEAD")) &&
				covers(one.path, path),
		)
		.map((one) => `${one.method} ${one.path}`);
	return method === "ALL" ? found : found.slice(0, 1);
}

/** The v4 half of the report, from the outcome of its check run. */
export function v4Half(
	outcome: CheckOutcome,
	v5: ReadonlyArray<Asked>,
): V4Half {
	if (!outcome.ok) return { error: outcome.error };
	if (!outcome.served && outcome.routes)
		return {
			notCovered: `Not covered: ${outcome.routes} route${outcome.routes === 1 ? "" : "s"} still on v4. This project's @expressots/core does not list them: upgrade it to the version of this CLI.`,
		};
	// Loaded here, so that no other command loads upgrade's code.
	const { covers } =
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		require("../upgrade/upgrade") as typeof import("../upgrade/upgrade");
	return {
		routes: (outcome.served ?? []).map((route) => {
			const first = answeredBy(route, v5, covers);
			return first.length > 0 ? { ...route, answeredBy: first } : route;
		}),
	};
}

/** The rows of v4's routes, for the table of `inspect`. */
export function v4Rows({
	routes = [],
}: V4Half): Array<[string, string, string, string]> {
	return routes.map(({ method, path, controller, handler, answeredBy }) => [
		method,
		path,
		controller ? `${controller}.${handler}` : "",
		answeredBy ? `v5 answers ${answeredBy.join(", ")}` : "",
	]);
}
