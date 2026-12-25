/**
 * What `upgrade` reports. A rule is a slug, not an `EXP` code: those name
 * failures of a running application.
 */

import type { WritePlan } from "./write";

/**
 * `blocked`: the module stays on v4 until it is fixed. `changed`: the
 * module can move, and a caller may notice.
 */
export type Level = "blocked" | "changed";

export type Rule =
	| "agents-file"
	| "app-hook"
	| "auth-provider"
	| "body-parsing"
	| "class-schema"
	| "controller-state"
	| "empty-get"
	| "env-order"
	| "error-shape"
	| "event-options"
	| "express-guard"
	| "express-interceptor"
	| "express-middleware"
	| "express-response"
	| "guard-status"
	| "legacy-decorators"
	| "middleware-dropped"
	| "mixed-state"
	| "no-v5-form"
	| "param-type"
	| "request-scope"
	| "shadowed-route"
	| "shared-class"
	| "shutdown-signal"
	| "string-html"
	| "string-token"
	| "trust-proxy"
	| "type-error"
	| "unknown-code"
	| "unlisted-controller"
	| "unresolved-import"
	| "unvalidated-body"
	| "v4-test";

/** The page that explains each rule, as the reports print it. */
export const RULES_PAGE =
	"https://doc.expresso-ts.com/docs/v5-preview/migrate-to-v5#<rule>";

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
	/** The blocked module this one waits for. The text names it once, with all that wait. */
	waitsFor?: string;
	/** How `message` begins, where only that differs from another finding. The text puts those together. */
	about?: string;
}

export type ModuleStatus = "ready" | "written" | "blocked" | "v5";

export interface ModuleReport {
	name: string;
	status: ModuleStatus;
	files: Array<string>;
	/** Of a ready module, the files that hold code of both versions after it. */
	unfinished?: Array<string>;
}

/** What a file of a ready module becomes: whole lines, at their v4 numbers. */
export interface FileChange {
	file: string;
	/** The file is not there yet. */
	created?: true;
	/** `old` is empty where `new` is only added, before `line`. */
	edits: Array<{ line: number; old: string; new: string }>;
}

/** What `--json` prints. */
export interface UpgradeResult {
	version: 1;
	mode: "dry-run" | "write";
	ok: boolean;
	modules: Array<ModuleReport>;
	findings: Array<Finding>;
	/** Where each rule is explained, with `<rule>` to fill in. Only with findings. */
	docs?: string;
	/** What the result is, where nothing has to be done. */
	notes?: Array<string>;
	/** What the ready modules become, and the project's own files with them. Proved to compile. Empty once written. */
	changes: Array<FileChange>;
	/** With `--write`: the files written. None if anything was in the way. */
	written?: Array<string>;
	next: Array<string>;
}

/** The result, with what only the text shows. */
export interface UpgradeReport {
	json: UpgradeResult;
	routes: Map<string, number>;
	/** `changes` as `diff -u` prints them, one entry per file. */
	diffs: Array<Array<string>>;
	/** Whether the project has a `format` script to run after. */
	hasFormat: boolean;
	/** What `--write` writes, when a module is ready. */
	plan?: WritePlan;
}
