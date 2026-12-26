/**
 * Download a template folder with degit into `targetDir`.
 *
 * degit is an ES module and this CLI is CommonJS. `import()` loads it on every
 * supported Node without the warning `require()` may print, and only when a
 * template is fetched, so no other command pays for it.
 *
 * Rejects with an `Error` whose `code` the callers read: `MISSING_REF` (no such
 * tag or branch, or no network), `DEST_NOT_EMPTY`, `MISSING_SUBDIR`, …
 */
export async function cloneTemplate(
	repo: string,
	targetDir: string,
): Promise<void> {
	const { default: degit } = await import("degit");
	await degit(repo, { force: false }).clone(targetDir);
}
