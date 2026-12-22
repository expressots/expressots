/**
 * What `upgrade` reports. A rule is a slug, not an `EXP` code: those name
 * failures of a running application.
 */

/**
 * `blocked`: the module stays on v4 until it is fixed. `changed`: the
 * module can move, and a caller may notice.
 */
export type Level = "blocked" | "changed";

export type Rule =
	| "agents-file"
	| "app-hook"
	| "auth-provider"
	| "class-schema"
	| "controller-state"
	| "empty-get"
	| "error-shape"
	| "event-options"
	| "express-guard"
	| "express-interceptor"
	| "express-middleware"
	| "express-response"
	| "guard-status"
	| "legacy-decorators"
	| "middleware-dropped"
	| "no-v5-form"
	| "param-type"
	| "request-scope"
	| "shadowed-route"
	| "shared-class"
	| "shutdown-signal"
	| "status-default"
	| "string-html"
	| "string-token"
	| "type-error"
	| "unknown-code"
	| "unlisted-controller"
	| "unresolved-import"
	| "unvalidated-body"
	| "v4-test";

export interface Finding {
	level: Level;
	rule: Rule;
	/** The module it is about; `"*"` for all of them; absent for none, as a test. */
	module?: string;
	/** From the project's root, with `/`. */
	file: string;
	line: number;
	message: string;
	fix: string;
}

export type ModuleStatus = "ready" | "blocked" | "v5";

export interface ModuleReport {
	name: string;
	status: ModuleStatus;
	files: Array<string>;
	/**
	 * Of a ready module, the files `changes` does not finish: their routes,
	 * guards, interceptors or application class are still v4's.
	 */
	unfinished?: Array<string>;
}

/** What a file of a ready module becomes: whole lines, at their v4 numbers. */
export interface FileChange {
	file: string;
	/** `old` is empty where `new` is only added, before `line`. */
	edits: Array<{ line: number; old: string; new: string }>;
}

/** What `--json` prints. */
export interface UpgradeResult {
	version: 1;
	mode: "dry-run";
	ok: boolean;
	modules: Array<ModuleReport>;
	findings: Array<Finding>;
	/** What the ready modules become. Proved to compile, not written. */
	changes: Array<FileChange>;
	next: Array<string>;
}

/** The result, with what only the text shows. */
export interface UpgradeReport {
	json: UpgradeResult;
	routes: Map<string, number>;
	/** `changes` as `diff -u` prints them, one entry per file. */
	diffs: Array<Array<string>>;
}
