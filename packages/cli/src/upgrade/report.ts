/** The readiness report as a person reads it. */

import chalk from "chalk";
import type { Finding, UpgradeReport } from "./findings";

/** The other steps install, with the package manager of the project. */
const isUpgrade = (step: string): boolean =>
	step.startsWith("expressots upgrade");

export function formatReport({
	json,
	routes,
	diffs,
	format,
}: UpgradeReport): Array<string> {
	const { modules, findings } = json;
	const isMixed = findings.some(({ rule }) => rule === "mixed-state");
	const v4 = modules.filter(({ status }) => status !== "v5");
	const ready = v4.filter(({ status }) => status === "ready").length;
	const { written } = json;
	const lines = [headline(v4.length, ready, isMixed, json), ""];
	const width = Math.max(0, ...modules.map(({ name }) => name.length));
	const blocking = findings.filter(({ level }) => level === "blocked");
	const first = blocking.filter(({ waitsFor }) => !waitsFor);
	const own = (name: string): number =>
		first.filter(({ module }) => module === name).length;
	const shared = own("*");
	const waiting = causes(blocking);
	for (const { name, status, files } of modules) {
		const held = own(name);
		const facts =
			status !== "blocked"
				? [
						count(files.length, "file"),
						...(routes.has(name)
							? [count(routes.get(name)!, "route")]
							: []),
					].join(", ")
				: [
						...(held > 0 ? [count(held, "finding")] : []),
						...(waiting.has(name)
							? [
									`waits for ${[...waiting.get(name)!].join(", ")}`,
								]
							: []),
						...(shared > 0 ? [`${shared} in the application`] : []),
					].join(", ");
		const colour =
			status === "blocked"
				? chalk.red
				: status === "ready" || status === "written"
					? chalk.green
					: chalk.dim;
		lines.push(
			`  ${colour(status.padEnd(7))}  ${name.padEnd(width)}  ${facts}`,
		);
	}
	for (const same of alike(first)) lines.push("", ...formatFinding(same));
	if (waiting.size > 0)
		lines.push(
			"",
			...formatWaiting(
				waiting,
				new Set(first.map(({ module }) => module)),
			),
		);
	for (const same of alike(
		findings.filter(({ level }) => level !== "blocked"),
	))
		lines.push("", ...formatFinding(same));
	for (const note of json.notes ?? []) lines.push("", note);
	// Once written, `git diff` shows it.
	if (diffs.length > 0 && !written?.length) {
		lines.push("", "What the ready modules become. It compiles:");
		for (const diff of diffs) lines.push("", ...diff.map(coloured));
	}
	const left = [
		...new Set(modules.flatMap(({ unfinished }) => unfinished ?? [])),
	].sort();
	if (left.length > 0)
		lines.push(
			"",
			"Of both versions, while v4 keeps the application class or a type:",
			...left.map((file) => `  ${file}`),
		);
	lines.push("");
	const [next] = json.next;
	if (written?.length) {
		const steps = [
			...json.next.filter((step) => !isUpgrade(step)),
			...(format ? [format] : []),
			"your tests",
		];
		const again = json.next.find(isUpgrade);
		lines.push(
			`Next: ${steps.join(", ")}. git diff shows every change.${again ? ` Then commit, fix what is blocked, and run ${again}` : ""}`,
		);
	} else if (next)
		lines.push(
			json.ok || (ready > 0 && next.endsWith("--write"))
				? `Next: ${next}${json.ok ? "" : ", which moves what is ready. Then fix what is blocked, and run it again."}`
				: `Next: fix what is blocked, then ${next}`,
		);
	// Once, and not on each finding: the rule is all that differs.
	if (json.docs) lines.push(`About each rule: ${json.docs}`);
	return lines;
}

function headline(
	v4: number,
	ready: number,
	isMixed: boolean,
	{ mode, written, changes, ok }: UpgradeReport["json"],
): string {
	if (written?.length)
		return isMixed
			? `On v4 and v5: ${count(written.length, "file")} written. It compiles, and both halves pass expressots check.`
			: `Upgraded to v5: ${count(written.length, "file")} written. It compiles and passes expressots check.`;
	if (v4 === 0 && !ok)
		return "Nothing was changed: no module of v4 was found, and a finding below says what is in the way.";
	if (v4 === 0)
		return changes.length > 0
			? "Every module is on v5 already. What only v4 needed can go."
			: "Every module is on v5 already. Nothing to do.";
	const can = `${ready} of ${count(v4, "module")} can move to v5`;
	return mode === "write"
		? `Nothing was changed: ${can}${ready > 0 ? ", and a finding below holds back every file" : ""}.`
		: `Dry run. ${can}; nothing was changed.`;
}

/**
 * What each waiting module waits for in the end: a module with a finding of
 * its own, past those that only wait themselves.
 */
function causes(
	blocking: ReadonlyArray<Finding>,
): Map<string, ReadonlySet<string>> {
	const next = new Map<string, Set<string>>();
	for (const { module, waitsFor } of blocking)
		if (module && waitsFor)
			next.set(module, (next.get(module) ?? new Set()).add(waitsFor));
	const found = new Map<string, ReadonlySet<string>>();
	for (const module of next.keys()) {
		const seen = new Set([module]);
		const ends = new Set<string>();
		for (const one of seen)
			if (next.has(one)) next.get(one)!.forEach((to) => seen.add(to));
			else ends.add(one);
		found.set(module, ends);
	}
	return found;
}

/** Each first cause once, with the modules that move when it is cleared. */
function formatWaiting(
	waiting: ReadonlyMap<string, ReadonlySet<string>>,
	shown: ReadonlySet<string | undefined>,
): Array<string> {
	const by = new Map<string, Array<string>>();
	for (const [module, ends] of waiting) {
		const cause = [...ends].join(", ");
		by.set(cause, [...(by.get(cause) ?? []), module]);
	}
	const lines: Array<string> = [];
	for (const [cause, modules] of by) {
		const hidden = cause.split(", ").filter((name) => !shown.has(name));
		lines.push(
			`${chalk.red("WAITING")}  for ${cause}: ${modules.join(", ")}`,
			`  Each shares a class or a request with it, itself or through another. Nothing to do here: clear ${cause}. --json has what each shares.${hidden.length > 0 ? ` Its findings: expressots upgrade ${hidden.join(" ")}` : ""}`,
		);
	}
	return lines;
}

/** Findings that say the same of several places, together. */
function alike(findings: ReadonlyArray<Finding>): Array<Array<Finding>> {
	const by = new Map<string, Array<Finding>>();
	for (const finding of findings) {
		const { rule, message, fix, about = "" } = finding;
		const key = JSON.stringify([rule, message.slice(about.length), fix]);
		by.set(key, [...(by.get(key) ?? []), finding]);
	}
	return [...by.values()];
}

function formatFinding(same: ReadonlyArray<Finding>): Array<string> {
	const [{ level, rule, message, fix, about = "" }] = same;
	const places = [
		...new Set(same.map(({ file, line }) => `${file}:${line}`)),
	];
	const label =
		level === "blocked" ? chalk.red("BLOCKED") : chalk.yellow("CHANGED");
	return [
		`${label}  ${places.join(", ")}  ${rule}`,
		`  ${together(same.map((one) => one.about ?? ""))}${message.slice(about.length)}`,
		`  Fix: ${fix}`,
	];
}

const GUARDS = "The guards of ";

/** "The guards of A", "The guards of B": "The guards of A, B". */
function together(all: ReadonlyArray<string>): string {
	const each = [...new Set(all)];
	const isGuards = each.every((one) => one.startsWith(GUARDS));
	return isGuards
		? GUARDS + each.map((one) => one.slice(GUARDS.length)).join(", ")
		: each.join("; ");
}

function coloured(line: string): string {
	if (line.startsWith("+")) return chalk.green(line);
	if (line.startsWith("-")) return chalk.red(line);
	return line.startsWith("@@") ? chalk.cyan(line) : line;
}

function count(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? "" : "s"}`;
}
