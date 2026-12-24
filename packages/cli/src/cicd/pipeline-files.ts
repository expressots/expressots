/**
 * The file of each platform's pipeline: `cicd` writes it, `containerize
 * --include-ci` too, and `cicd validate` looks for it.
 */
export const PIPELINE_FILES = {
	github: ".github/workflows/ci.yml",
	gitlab: ".gitlab-ci.yml",
	circleci: ".circleci/config.yml",
	jenkins: "Jenkinsfile",
	bitbucket: "bitbucket-pipelines.yml",
	azure: "azure-pipelines.yml",
} as const;

/** On GitHub `containerize` writes one of its own, beside that of `cicd`. */
export const GITHUB_DOCKER_PIPELINE = ".github/workflows/cd-docker.yml";
