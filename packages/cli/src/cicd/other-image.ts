/**
 * The targets that do not run the image that the pipeline pushed and scanned,
 * and what a project needs for that. The pipeline cannot do it by itself: each
 * needs a secret, a right or a kind of service that it does not ask for.
 */
const OTHER_IMAGE = {
	railway: [
		"`railway up` builds another image, from the source. To run the one that was",
		"pushed, make it the source of the service at Railway, with access to the",
		"registry.",
	],
	fly: [
		"This builds another image, from the source. To run the one that was pushed,",
		"use `flyctl deploy --image`, with a registry that Fly.io can read.",
	],
	render: [
		"Render deploys what its service names, which may be the source. To run the",
		"image that was pushed, make a service from an image, with access to the",
		"registry, and add `imgURL` to the address of the hook.",
	],
	ecs: [
		"The service starts the image that its task definition names. To run the one",
		"that was pushed, register a task definition with it, which needs the rights",
		"ecs:RegisterTaskDefinition and iam:PassRole.",
	],
};

/** A comment that says so in the file, each line after the indent. */
export const otherImage = (
	target: keyof typeof OTHER_IMAGE,
	indent: string,
	mark = "#",
): string =>
	OTHER_IMAGE[target].map((line) => `${indent}${mark} ${line}\n`).join("");
