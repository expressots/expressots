/**
 * The options that a pipeline repeats: in YAML, in the conditions of GitHub and
 * Azure, in Groovy. One that is no such value is refused before the first file.
 */

/** Whether an option can be written: `true`, or what is wrong and the fix. */
type Check = true | string;

const refused = (option: string, value: string, fix: string): string =>
	`${JSON.stringify(value)} cannot be the value of ${option}. ${fix}`;

/** By the rules of `git check-ref-format`, without the signs of a pattern. */
export const checkBranch = (value: string): Check =>
	(/^[\p{L}\p{M}\p{N}_#@][\p{L}\p{M}\p{N}_./@#+-]*$/u.test(value) &&
		!/\.\.|\/\/|\/\.|@\{|\.lock(\/|$)|[/.]$|^@$/.test(value)) ||
	refused(
		"--branch",
		value,
		'Name one branch of the repository, such as "main" or "release/1.x", with letters, digits and . _ / - @ # alone.',
	);

/** A host, with a port and a path where it has them. */
export const checkRegistry = (value: string): Check =>
	/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?(\/[a-z0-9]+([._-]+[a-z0-9]+)*)*$/i.test(
		value,
	) ||
	refused(
		"--docker-registry",
		value,
		'Name the host as `docker login` takes it, without "https://" and without a "/" at the end, such as "ghcr.io" or "registry.example.com:5000".',
	);

/** A version that is a tag of the image `node`, and that `setup-node` takes. */
export const checkNodeVersion = (value: string): Check =>
	/^\d+(\.\d+){0,2}$/.test(value) ||
	refused(
		"--node-version",
		value,
		'Name a version by its number, such as "24" or "24.1.0".',
	);

/** Stop for the first option that no pipeline can have. */
export function checkPipelineValues(values: {
	branch: string;
	dockerRegistry?: string;
	nodeVersion?: string;
}): void {
	const { branch, dockerRegistry, nodeVersion } = values;
	for (const result of [
		checkBranch(branch),
		// Without a value, or with an empty one, the default counts.
		!dockerRegistry || checkRegistry(dockerRegistry),
		!nodeVersion || checkNodeVersion(nodeVersion),
	]) {
		if (result !== true) throw new Error(result);
	}
}
