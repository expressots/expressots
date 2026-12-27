import {
	type BuildSecret,
	ciSecretOptions,
	findRegistry,
} from "../utils/registry";
import { action } from "./actions";
import { image } from "./images";
import { INFORMATIVE } from "./project-checks";

/** One command of a scan, with what a reader has to know about it. */
type Scan = { name: string; comments: Array<string>; options: string };

const LIST: Scan = {
	name: "List the weaknesses of the pushed image",
	comments: [INFORMATIVE],
	options: "--severity HIGH,CRITICAL --exit-code 0",
};

/**
 * What stops here has a fix. One of the system goes with a newer base image.
 * One in npm goes with npm: the production image that `containerize` writes has
 * none, because nothing in it calls npm. A Dockerfile from before that has.
 */
const STOP: Scan = {
	name: "Stop for a critical weakness that a newer version fixes",
	comments: [
		"One in usr/local/lib/node_modules is in the npm of the base image, which",
		"the application does not run: `expressots containerize --force` writes a",
		"Dockerfile that takes npm out.",
	],
	options: "--severity CRITICAL --ignore-unfixed --exit-code 1",
};

const SCANS = [LIST, STOP];

const comment = ({ comments }: Scan, indent: string, mark = "#"): string =>
	comments.map((line) => `${indent}${mark} ${line}\n`).join("");

/**
 * The image that this run pushed, by its digest. It needs the steps `meta` and
 * `build` in the same job. The first tag is there for the name of the image,
 * which it has in lower case, as a registry wants it.
 */
const PUSHED =
	"${{ fromJSON(steps.meta.outputs.json).tags[0] }}@${{ steps.build.outputs.digest }}";

/** The steps that scan the image on GitHub, before a job deploys it. */
export const githubImageScan = (condition = ""): Array<string> => {
	const when = condition ? `\n        if: ${condition}` : "";
	return [
		`${comment(LIST, "      ")}      - name: ${LIST.name}${when}
        uses: ${action("aquasecurity/trivy-action")}
        with:
          image-ref: ${PUSHED}
          format: 'table'
          severity: 'HIGH,CRITICAL'
          exit-code: '0'
`,
		`${comment(STOP, "      ")}      - name: ${STOP.name}${when}
        uses: ${action("aquasecurity/trivy-action")}
        with:
          image-ref: ${PUSHED}
          format: 'table'
          severity: 'CRITICAL'
          ignore-unfixed: true
          exit-code: '1'
`,
	];
};

/**
 * The same on Azure, in the job that built and pushed the image, which is
 * still there. `name` is the variable that has the name of the image.
 */
export const azureImageScan = (name: string): string => {
	const scan = `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache ${image("aquasec/trivy")} image`;
	// Docker@2 puts the registry of the service connection before the name.
	const find = `image=$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '(^|/)$(${name}):$(Build.BuildId)$' | head -n 1)`;
	return SCANS.map(
		(each) => `${comment(each, "          ")}          - script: |
              ${find}
              ${scan} ${each.options} "$image"
            displayName: '${each.name}'
`,
	).join("\n");
};

/** From the registry, with the account that pushed: no Docker is needed. */
const REMOTE = "image --image-src remote";

/** The variables of the platform that have the account of the registry. */
export type Account = { user: string; password: string };

const login = ({ user, password }: Account): string =>
	`export TRIVY_USERNAME="${user}" TRIVY_PASSWORD="${password}"`;

/** The job that scans the image on GitLab, in the stage `scan`. */
export const gitlabImageScan = (
	pushed: string,
	account: Account,
	branches: Array<string>,
): string => `# Scan the image that this run pushed, before a job deploys it
scan-image:
  stage: scan
  image:
    name: ${image("aquasec/trivy")}
    entrypoint: [""]
  variables:
    GIT_STRATEGY: none
  cache: []
  dependencies: []
  script:
    - ${login(account)}
${SCANS.map((each) => `${comment(each, "    ")}    - trivy ${REMOTE} ${each.options} "${pushed}"\n`).join("")}  only:
${branches.map((branch) => `    - '${branch}'\n`).join("")}
`;

/** The job that scans the image on CircleCI, before the one that deploys. */
export const circleCiImageScan = (pushed: string): string => `  scan-image:
    docker:
      - image: ${image("aquasec/trivy")}
    steps:
${SCANS.map(
	(each) => `${comment(each, "      ")}      - run:
          name: ${each.name}
          command: |
            ${login({ user: "$DOCKER_LOGIN", password: "$DOCKER_PASSWORD" })}
            trivy ${REMOTE} ${each.options} "${pushed}"
`,
).join("")}
`;

/** The commands that scan the image on Bitbucket, in the step that pushed. */
export const bitbucketImageScan = (pushed: string): string => {
	// A step may mount only what is in the folder of the repository.
	const run = `docker run --rm -e TRIVY_USERNAME -e TRIVY_PASSWORD -v "$BITBUCKET_CLONE_DIR/.trivy:/root/.cache" ${image("aquasec/trivy")}`;
	return `          - ${login({ user: "$DOCKER_USERNAME", password: "$DOCKER_PASSWORD" })}
${SCANS.map((each) => `${comment(each, "          ")}          - ${run} ${REMOTE} ${each.options} "${pushed}"\n`).join("")}`;
};

/** Jenkins stops at a credential it does not have, so an optional one is tried. */
export function jenkinsCredentials(
	secrets: Array<BuildSecret>,
	build: string,
): string {
	const credential = ({ env }: BuildSecret): string =>
		`string(credentialsId: '${env}', variable: '${env}')`;
	const required = `[${secrets
		.filter(({ optional }) => !optional)
		.map(credential)
		.join(", ")}]`;
	const optional = secrets.filter((secret) => secret.optional);
	const list = optional.length > 0 ? "credentials" : required;
	const tries = optional.map(
		(secret) => `
                    try {
                        withCredentials([${credential(secret)}]) {
                            credentials << ${credential(secret)}
                        }
                    } catch (org.jenkinsci.plugins.credentialsbinding.impl.CredentialNotFoundException missing) {
                        echo 'No credential ${secret.env}, which is optional'
                    }`,
	);
	return `${optional.length > 0 ? `def credentials = ${required}${tries.join("")}\n                    ` : ""}withCredentials(${list}) {
                        ${build}
                    }`;
}

/**
 * The stages that build, push and scan the image on Jenkins. They leave its
 * name in `IMAGE`, for the stage that deploys it.
 */
export const jenkinsImage = ({
	branch,
	packageManager,
	dockerfile,
	scan,
}: {
	branch: string;
	packageManager: string;
	dockerfile?: string;
	scan: boolean;
}): string => {
	const when = `            when {
                branch '${branch}'
            }`;
	const account = (user: string, password: string): string =>
		`withCredentials([usernamePassword(credentialsId: 'docker-hub-credentials', usernameVariable: '${user}', passwordVariable: '${password}')])`;
	const { secrets } = findRegistry(packageManager);
	const options = `${ciSecretOptions(packageManager)}${dockerfile ? `-f ${dockerfile} ` : ""}`;
	const build = `docker.build(env.IMAGE${options && `, "${options}."`})`;
	const buildWithSecrets =
		secrets.length === 0 ? build : jenkinsCredentials(secrets, build);
	const run = `docker run --rm -e TRIVY_USERNAME -e TRIVY_PASSWORD -v trivy-cache:/root/.cache ${image("aquasec/trivy")}`;
	return `        stage('Docker Build') {
${when}
            steps {
                // Docker Hub wants the account in the name of the image.
                ${account("DOCKER_USER", "DOCKER_PASSWORD")} {
                    script {
                        env.IMAGE = "\${env.DOCKER_USER}/\${env.DOCKER_IMAGE}:\${env.BUILD_NUMBER}"
                    }
                }
                script {
                    ${buildWithSecrets}
                }
            }
        }
        
        stage('Docker Push') {
${when}
            steps {
                script {
                    docker.withRegistry('https://registry.hub.docker.com', 'docker-hub-credentials') {
                        docker.image(env.IMAGE).push()
                        docker.image(env.IMAGE).push('latest')
                    }
                }
            }
        }
${
	scan
		? `        
        stage('Scan Image') {
${when}
            steps {
                ${account("TRIVY_USERNAME", "TRIVY_PASSWORD")} {
${SCANS.map((each) => `${comment(each, "                    ", "//")}                    sh '${run} ${REMOTE} ${each.options} "$IMAGE"'\n`).join("")}                }
            }
        }
`
		: ""
}`;
};
