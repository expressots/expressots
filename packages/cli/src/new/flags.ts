/** The flags of `expressots new`, as yargs hands them over. */
export type NewFlags = {
	compat?: boolean;
	preview?: boolean;
	packageManager?: string;
	template?: string;
	target?: string;
	preset?: string;
	events?: boolean;
};

const refuse = (what: string, fix: string): never => {
	throw new Error(`${what} ${fix}`);
};

/**
 * Whether the flags fit together, checked before a question is asked or
 * anything is written. `new` writes v5; the flags that shape one of v4's
 * templates need `--compat`, and the refusal says what v5 has instead.
 *
 * Import-free, so that the tests need not load the whole of `new`.
 */
export function validateNewFlags(flags: NewFlags): true {
	const { compat, preview, template, target, preset, events } = flags;
	if (compat && preview)
		refuse("--preview is v5 and --compat is v4.", "Leave one of them out.");
	if (!compat) {
		if (template !== undefined)
			refuse(
				`-t ${template} is a v4 template, and v5 has one starter.`,
				"Leave out -t, or add --compat for v4.",
			);
		if (target !== undefined)
			refuse(
				"--target shapes v4's micro template; the v5 starter runs on Node.js.",
				"Leave out --target, or use --compat -t micro.",
			);
		if (preset !== undefined)
			refuse(
				"--preset is for v4: v5 takes micro middleware in createApp(..., { middleware }).",
				"Leave out --preset, or add --compat for v4.",
			);
		if (events)
			refuse(
				"-e is for v4: the v5 starter already has events (@onEvent).",
				"Leave out -e, or add --compat for v4.",
			);
		return true;
	}
	const shape = Object.entries({ template, target, preset, events }).find(
		([, value]) => value !== undefined && value !== false,
	);
	if (shape && flags.packageManager === undefined)
		refuse(
			`--${shape[0]} answers a question, so --package-manager has to be answered too.`,
			"Add -p <npm|yarn|pnpm|bun>, or leave out both to be asked.",
		);
	if (target !== undefined && template !== "micro")
		refuse(
			`The "${target}" target supports only the "micro" template.`,
			"Add -t micro.",
		);
	if (template === "micro" && (preset !== undefined || events))
		refuse(
			`${events ? "--events" : "--preset"} is for the application template.`,
			"Leave it out, or use -t application.",
		);
	return true;
}
