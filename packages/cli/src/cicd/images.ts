/**
 * The images of others that the pipelines run, each at a released version and
 * at its digest. A tag can be moved to other code, which would then run with
 * the secrets of the project; a digest cannot. The official `node`, `docker`
 * and `alpine` stay at a major version.
 *
 * To update one, look its version up at Docker Hub, and take the digest of:
 *
 *     docker buildx imagetools inspect aquasec/trivy:0.77.0
 */
const IMAGES = {
	// Has a shell, which registry.k8s.io/kubectl has not. bitnami/kubectl has
	// no tag but `latest` any more. kubectl works with a cluster one minor
	// version older or newer, so this one with 1.36 to 1.38.
	"alpine/kubectl": {
		version: "1.37.4",
		digest: "sha256:136244cac5bf940974aaf48ff41e9a97337d1c48414609a0bdabad914f483fba",
	},
	"aquasec/trivy": {
		version: "0.77.0",
		digest: "sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36",
	},
};

/** An image as a pipeline names it. */
export function image(name: keyof typeof IMAGES): string {
	const { version, digest } = IMAGES[name];
	return `${name}:${version}@${digest}`;
}

/** The major versions that `cimg/node` has no tag for, by their last minor. */
const CIRCLECI_NODE: Record<string, string> = {
	"18": "18.20",
	"19": "19.9",
	"20": "20.20",
	"21": "21.7",
	"23": "23.11",
	"25": "25.9",
};

/** CircleCI's own Node image for a version, which may be a major one. */
export function circleCiNodeImage(nodeVersion: string): string {
	return `cimg/node:${CIRCLECI_NODE[nodeVersion] ?? nodeVersion}`;
}
