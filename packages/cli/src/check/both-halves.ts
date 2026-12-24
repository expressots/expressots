/**
 * A project on both versions: v4's application answers behind v5's, and
 * `main.ts` starts it with `getRequestListener()`. A check run of `main.ts`
 * wires every v4 module and ends there, before `serve()` opens a port. So
 * `main.ts` is run only where it makes that call: any other would listen.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { globSync } from "glob";
import { callsMethod } from "../utils/v5-wiring";
import type { CheckFailure, CheckOutcome } from "./run-check";
import { TEST_FILE } from "./unlisted";

/** The name of v4's error where only v5's is known. */
const NOT_CHECKED = "NotChecked";
const START = "getRequestListener";

/** Where a project starts its v4 half, relative to its root. */
export interface V4Start {
	file: string;
	/** Whether that is the entry point. */
	isEntry: boolean;
}

/** The file that starts v4's application behind v5's, if there is one. */
export function findV4Start(
	root: string,
	sourceRoot: string,
	entryPoint: string,
): V4Start | undefined {
	const starts = (file: string): boolean => {
		const text = readFileSync(join(root, file), "utf8");
		return text.includes(START) && callsMethod(text, START);
	};
	const entry = `${sourceRoot}/${entryPoint}.ts`;
	if (existsSync(join(root, entry)) && starts(entry))
		return { file: entry, isEntry: true };
	const file = globSync("**/*.{ts,tsx,mts,cts}", {
		cwd: join(root, sourceRoot),
		ignore: "**/node_modules/**",
		posix: true,
	})
		.filter((one) => !TEST_FILE.test(one))
		.sort()
		.map((one) => `${sourceRoot}/${one}`)
		.find(starts);
	return file === undefined ? undefined : { file, isEntry: false };
}

/** Why the v4 half was not looked at, though there is one. */
export function notStarted(
	loader: string | undefined,
	start: V4Start | undefined,
	entry: string,
): string | undefined {
	if (!start) {
		return (
			loader &&
			`${loader} ${entry} does not start it with ${START}(), so it cannot be checked.`
		);
	}
	return `Not covered: the v4 application that ${start.file} starts. Its half is checked where ${entry} itself calls ${START}().`;
}

/** Whether v4's run stopped on what stopped v5's: `main.ts` loads the app file too. */
function isSame(v5: CheckFailure, v4: CheckFailure): boolean {
	return (
		(v5.code === v4.code && v5.summary === v4.summary) ||
		(v4.output?.includes(v5.summary) ?? false)
	);
}

/**
 * One outcome for both halves. Its counts stay v5's; v4's are under `v4`.
 * `error` says its half, and `v4.error` is there only beside one of v5.
 */
export function bothHalves(v5: CheckOutcome, v4: CheckOutcome): CheckOutcome {
	const rest = { ...v5 };
	delete rest.notCovered;
	delete rest.error;
	if (v5.ok) {
		const { error, ...counts } = v4;
		return {
			...rest,
			ok: v4.ok,
			v4: counts,
			...(error && { error: { ...error, half: "v4" } }),
		};
	}
	const error: CheckFailure = {
		...(v5.error ?? {
			name: "CheckError",
			summary: "Check failed.",
			message: "Check failed.",
		}),
	};
	error.half ??= "v5";
	// v4's own code can stop the app file: then `error` is v4's.
	if (error.half === "v4")
		return { ...rest, ok: false, v4: { ok: false }, error };
	const summary =
		"Not checked: it loads what stopped the v5 half. Correct that first.";
	return {
		...rest,
		ok: false,
		v4:
			v4.error && isSame(error, v4.error)
				? {
						ok: false,
						error: { name: NOT_CHECKED, summary, message: summary },
					}
				: v4,
		error,
	};
}

export const isNotChecked = ({ error }: CheckOutcome): boolean =>
	error?.name === NOT_CHECKED;

/** A line of `check` with the half it is about: "Check of the v4 half passed …". */
export function ofHalf(line: string, half: CheckFailure["half"]): string {
	return line.replace(
		/^Check (passed|failed)/,
		half === "both"
			? "Check $1 in what both halves load"
			: `Check of the ${half} half $1`,
	);
}
