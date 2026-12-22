/** The readiness report as a person reads it. */

import chalk from "chalk";
import type { Finding, UpgradeReport } from "./findings";

export function formatReport({
	json,
	routes,
	diffs,
	hasFormat,
}: UpgradeReport): Array<string> {
	const { modules, findings } = json;
	const v4 = modules.filter(({ status }) => status !== "v5");
	const ready = v4.filter(({ status }) => status === "ready").length;
	const { written } = json;
	const lines = [headline(v4.length, ready, json), ""];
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
				: status === "ready" || status === "written"
					? chalk.green
					: chalk.dim;
		lines.push(
			`  ${colour(status.padEnd(7))}  ${name.padEnd(width)}  ${facts}`,
		);
	}
	for (const finding of findings) lines.push("", ...formatFinding(finding));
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
			"Still part v4, by the application class or a type of v4's:",
			...left.map((file) => `  ${file}`),
		);
	lines.push("");
	const [next] = json.next;
	if (written?.length)
		lines.push(
			`Next: ${next}${hasFormat ? ", npm run format" : ""}, and your tests. git diff shows every change.`,
		);
	else if (json.next.length > 0)
		lines.push(
			json.ok
				? `Next: ${next}`
				: `Next: fix what is blocked, then ${next}`,
		);
	else if (ready > 0)
		lines.push(
			"Nothing is in the way of these. --write moves all modules at once: run it without naming any.",
		);
	// Once, and not on each finding: the rule is all that differs.
	if (json.docs) lines.push(`About each rule: ${json.docs}`);
	return lines;
}

function headline(
	v4: number,
	ready: number,
	{ mode, written, changes }: UpgradeReport["json"],
): string {
	if (written?.length)
		return `Upgraded to v5: ${count(written.length, "file")} written. It compiles and passes expressots check.`;
	if (v4 === 0)
		return changes.length > 0
			? "Every module is on v5 already. What only v4 needed can go."
			: "Every module is on v5 already. Nothing to do.";
	const can = `${ready} of ${count(v4, "module")} can move to v5`;
	return mode === "write"
		? `Nothing was changed: ${can}, and --write needs all of them.`
		: `Dry run. ${can}; nothing was changed.`;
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
