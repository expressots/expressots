/** The readiness report as a person reads it. */

import chalk from "chalk";
import type { Finding, UpgradeReport } from "./findings";

export function formatReport({
	json,
	routes,
	diffs,
}: UpgradeReport): Array<string> {
	const { modules, findings } = json;
	const v4 = modules.filter(({ status }) => status !== "v5");
	const ready = v4.filter(({ status }) => status === "ready").length;
	const lines = [
		v4.length === 0
			? "Every module is on v5 already. Nothing to do."
			: `Dry run. ${ready} of ${count(v4.length, "module")} can move to v5; nothing was changed.`,
		"",
	];
	const width = Math.max(0, ...modules.map(({ name }) => name.length));
	const own = (name: string): number =>
		findings.filter(
			({ level, module }) => level === "blocked" && module === name,
		).length;
	const shared = own("*");
	for (const { name, status, files } of modules) {
		const blocking = own(name);
		const facts =
			status !== "blocked"
				? [
						count(files.length, "file"),
						...(routes.has(name)
							? [count(routes.get(name)!, "route")]
							: []),
					].join(", ")
				: [
						...(blocking > 0 ? [count(blocking, "finding")] : []),
						...(shared > 0 ? [`${shared} in the application`] : []),
					].join(", ");
		const colour =
			status === "blocked"
				? chalk.red
				: status === "ready"
					? chalk.green
					: chalk.dim;
		lines.push(
			`  ${colour(status.padEnd(7))}  ${name.padEnd(width)}  ${facts}`,
		);
	}
	for (const finding of findings) lines.push("", ...formatFinding(finding));
	if (diffs.length > 0) {
		lines.push("", "What the ready modules become. It compiles:");
		for (const diff of diffs) lines.push("", ...diff.map(coloured));
	}
	const left = [
		...new Set(modules.flatMap(({ unfinished }) => unfinished ?? [])),
	].sort();
	if (left.length > 0)
		lines.push(
			"",
			"Not rewritten yet: routes, guards, interceptors and the application class. They are in",
			...left.map((file) => `  ${file}`),
		);
	lines.push("");
	if (json.next.length > 0)
		lines.push(`Next: fix what is blocked, then ${json.next[0]}`);
	else if (v4.length > 0)
		lines.push(
			"Nothing is in the way. This version only shows the change; a later one will make it.",
		);
	return lines;
}

function formatFinding(finding: Finding): Array<string> {
	const { level, rule, file, line, message, fix } = finding;
	const label =
		level === "blocked" ? chalk.red("BLOCKED") : chalk.yellow("CHANGED");
	return [
		`${label}  ${file}:${line}  ${rule}`,
		`  ${message}`,
		`  Fix: ${fix}`,
	];
}

function coloured(line: string): string {
	if (line.startsWith("+")) return chalk.green(line);
	if (line.startsWith("-")) return chalk.red(line);
	return line.startsWith("@@") ? chalk.cyan(line) : line;
}

function count(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? "" : "s"}`;
}
