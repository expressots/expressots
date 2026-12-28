import type { CommandModule } from "yargs";
import type { Refusal } from "./project-error";

/** The names a command answers to: `generate` and `g`. */
export function namesOf({
	command,
	aliases,
}: Pick<CommandModule, "command" | "aliases">): Array<string> {
	return [command ?? [], aliases ?? []]
		.flat()
		.map((usage) => usage.split(" ")[0]);
}

/** Letters to add, drop, change or swap to get from one word to the other. */
function distance(a: string, b: string): number {
	const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)];
	for (let i = 1; i <= a.length; i++) {
		rows[i] = [i];
		for (let j = 1; j <= b.length; j++) {
			const isSame = a[i - 1] === b[j - 1];
			rows[i][j] = Math.min(
				rows[i - 1][j] + 1,
				rows[i][j - 1] + 1,
				rows[i - 1][j - 1] + (isSame ? 0 : 1),
			);
			if (
				i > 1 &&
				j > 1 &&
				a[i - 1] === b[j - 2] &&
				a[i - 2] === b[j - 1]
			)
				rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
		}
	}
	return rows[a.length][b.length];
}

/** The word that was probably meant: at most a third of it is wrong. */
function nearest(
	word: string,
	among: ReadonlyArray<string>,
): string | undefined {
	const close = (start: (name: string) => string): string | undefined =>
		among
			.map((name) => ({
				name,
				length: start(name).length,
				far: distance(word, start(name)),
			}))
			.filter(({ length, far }) => far <= Math.ceil(length / 3))
			.sort((a, b) => a.far - b.far)[0]?.name;
	// Else a long name that was cut short: `--packge` for `--package-manager`.
	return (
		close((name) => name) ??
		(word.length > 3 ? close((name) => name.split("-")[0]) : undefined)
	);
}

const typed = (args: ReadonlyArray<string>): string =>
	["expressots", ...args]
		.map((arg) => (/^[\w@%+=:,./\\-]+$/.test(arg) ? arg : `'${arg}'`))
		.join(" ");

/**
 * What to say to a call that yargs refuses for a word it does not know: the
 * command, an option or an argument.
 *
 * @param args - What was typed after `expressots`.
 * @param unknown - The words yargs named, without dashes.
 * @param commands - Every name of every command.
 * @param options - The options of the command that was called.
 */
export function wrongCall(
	args: ReadonlyArray<string>,
	unknown: ReadonlyArray<string>,
	commands: ReadonlyArray<string>,
	options: ReadonlyArray<string>,
): Refusal {
	const [command = ""] = args;
	if (!commands.includes(command)) {
		const meant = command.startsWith("-")
			? undefined
			: nearest(command, commands);
		return {
			summary: `Unknown command [${command}].`,
			fix: meant ? typed([meant, ...args.slice(1)]) : "expressots help",
		};
	}
	const help = `expressots ${command} --help`;
	const at = args.findIndex(
		(arg, i) =>
			i > 0 &&
			/^--?[^-]/.test(arg) &&
			unknown.includes(arg.replace(/^--?(?:no-)?/, "").split("=")[0]),
	);
	if (at === -1) {
		// Short options in one word, `-xz`, are named one by one.
		const extra = args.slice(1).find((arg) => unknown.includes(arg));
		return {
			summary: extra
				? `"expressots ${command}" does not take the argument "${extra}".`
				: `"expressots ${command}" does not know: ${unknown.join(", ")}.`,
			fix: help,
		};
	}
	const [option, ...value] = args[at].split("=");
	const isNegated = /^--no-/.test(option);
	const word = option.replace(/^--?(?:no-)?/, "");
	const meant =
		word.length > 1
			? nearest(
					word,
					options.filter((name) => name.length > 1),
				)
			: undefined;
	const right = [`--${isNegated ? "no-" : ""}${meant}`, ...value].join("=");
	return {
		summary: `"expressots ${command}" has no option ${option}.`,
		fix: meant
			? typed([
					...args.slice(0, at),
					...(args.includes(right) ? [] : [right]),
					...args.slice(at + 1),
				])
			: help,
	};
}
