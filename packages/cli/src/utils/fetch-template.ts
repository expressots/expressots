import { cloneTemplate } from "./clone-template";
import { BUNDLE_VERSION } from "./version";

/** What `EXPRESSOTS_TEMPLATE_REF` says: a tag or branch to try instead. */
const override = (): string =>
	process.env.EXPRESSOTS_TEMPLATE_REF?.trim() || "";

/** The tag of `expressots/templates` that a release pushes for this CLI. */
export const resolveTemplateRef = (): string =>
	override() || `v${BUNDLE_VERSION}`;

export const buildTemplateRepo = (folder: string, ref: string): string =>
	`expressots/templates/${folder}#${ref}`;

/**
 * Copy a folder of `expressots/templates` into `targetDir`.
 *
 * Without this version's tag it fails. No other ref takes its place: the
 * templates pin the packages of their own version, so a project from another
 * one would not fit this CLI.
 */
export async function fetchTemplate(
	folder: string,
	targetDir: string,
): Promise<void> {
	const ref = resolveTemplateRef();
	try {
		await cloneTemplate(buildTemplateRepo(folder, ref), targetDir);
	} catch (error) {
		const { code } = error as { code?: string };
		if (code !== "MISSING_REF") throw error;
		// degit says the same without a network.
		throw Object.assign(
			new Error(
				override()
					? `expressots/templates has no tag or branch "${ref}", or GitHub cannot be reached. Check the network and EXPRESSOTS_TEMPLATE_REF, or unset it to use the tag v${BUNDLE_VERSION}.`
					: `expressots/templates has no tag "${ref}", which CLI ${BUNDLE_VERSION} needs, or GitHub cannot be reached. Check the network. A new release gets its tag some minutes after npm has it: try again then, or use the last release: npx @expressots/cli@latest`,
			),
			{ code },
		);
	}
}
