/**
 * The npm packages that a pipeline installs or runs beside the project's own,
 * each at one version: without it, npm takes the newest, which would then run
 * with the secrets of the project. A version on npm cannot be replaced.
 *
 * To update one: `npm view @railway/cli version`
 */
const NPM_TOOLS = {
	"@railway/cli": "5.91.2",
	codecov: "3.8.3",
};

/** A package as npm and npx take it, with its version. */
export const npmTool = (name: keyof typeof NPM_TOOLS): string =>
	`${name}@${NPM_TOOLS[name]}`;
