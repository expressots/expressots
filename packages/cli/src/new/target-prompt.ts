/**
 * Deployment-target rules shared by the flags path and the interactive
 * wizard.
 *
 * These live in their own module rather than in `new/cli.ts` because that
 * module pulls in the whole scaffold pipeline (yargs, degit, inquirer) as a
 * side effect of importing `./form`. Keeping the rules import-free lets both
 * `form.ts` and the tests use them without booting the CLI.
 */

export function validateTargetTemplate(
	target?: string,
	template?: string,
): true {
	if (target === "cloudflare" && template !== "micro") {
		throw new Error(
			'The "cloudflare" target supports only the "micro" template.',
		);
	}
	return true;
}

/**
 * Whether the interactive wizard should offer a deployment-target prompt for
 * the chosen template. Mirrors `validateTargetTemplate`: only `micro` has a
 * non-Node target today, so every other template skips the question rather
 * than showing a list with one selectable entry.
 */
export function templateSupportsTargetPrompt(templateChoice: string): boolean {
	return templateChoice.startsWith("Micro");
}

/**
 * Map a wizard target choice onto the same value the `--target` flag takes.
 * Returning undefined for the Node.js choice keeps "no target" as the
 * scaffold's default path rather than a distinct code path.
 */
export function resolveTargetFromChoice(choice: string): string | undefined {
	return choice.startsWith("Cloudflare Workers") ? "cloudflare" : undefined;
}

/**
 * `--preview` stands for the v5 preview template, so the flags that pick or
 * shape another template cannot come with it. Checked before anything is
 * fetched, with one line saying why.
 */
export function validatePreviewFlags(
	preview: boolean | undefined,
	flags: {
		template?: string;
		target?: string;
		preset?: string;
		events?: boolean;
	},
): true {
	if (!preview) return true;
	if (flags.template !== undefined) {
		throw new Error(
			"--preview picks the v5 preview template: leave out -t / --template.",
		);
	}
	if (flags.target !== undefined) {
		throw new Error(
			"--preview runs on Node.js: the cloudflare target is for the micro template.",
		);
	}
	if (flags.preset !== undefined) {
		throw new Error(
			"--preview takes no middleware preset: pass micro middleware to createApp(..., { middleware }).",
		);
	}
	if (flags.events) {
		throw new Error(
			"--preview already includes events (@onEvent): leave out -e / --events.",
		);
	}
	return true;
}
