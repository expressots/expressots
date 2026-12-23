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
	const isMixed = findings.some(({ rule }) => rule === "mixed-state");
	const v4 = modules.filter(({ status }) => status !== "v5");
	const ready = v4.filter(({ status }) => status === "ready").length;
	const { written } = json;
	const lines = [headline(v4.length, ready, isMixed, json), ""];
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
			...json.next.filter((step) => step.startsWith("npm")),
			...(hasFormat ? ["npm run format"] : []),
			"your tests",
		];
		const again = json.next.find((step) => !step.startsWith("npm"));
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
