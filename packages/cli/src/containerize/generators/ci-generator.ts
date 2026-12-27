import chalk from "chalk";
import { stdout } from "process";
import { DEFAULT_NODE } from "../analyzers/node-version";
import type { ProjectAnalysis } from "../analyzers/project-analyzer";
import {
	getAuditCommand,
	getCiInstallCommand,
	getRunScriptCommand,
	isYarnBerry,
} from "../../utils/package-manager-commands";
import { printBullet, printSection, printWarning } from "../../utils/cli-ui";
import { action } from "../../cicd/actions";
import {
	checkVariables,
	endToEndScript,
	findEndToEnd,
	NO_END_TO_END,
	type EndToEnd,
} from "../../cicd/end-to-end";
import { circleCiNodeImage, image } from "../../cicd/images";
import {
	azureImageScan,
	bitbucketImageScan,
	circleCiImageScan,
	githubImageScan,
	gitlabImageScan,
	jenkinsImage,
} from "../../cicd/image-scan";
import { ciInstall, githubSetup } from "../../cicd/package-manager";
import {
	findProjectChecks,
	INFORMATIVE,
	printProjectChecks,
	type ProjectChecks,
} from "../../cicd/project-checks";
import {
	azureAudit,
	azureInstall,
	circleCiInstallCommand,
	emptyYarnVariables,
	githubInstall,
	githubYarnVariables,
	jenkinsInstall,
	listInstall,
} from "../../cicd/registry-install";
import {
	jenkinsCredentials,
	printUnread,
	TEST_VALUES,
	testSteps,
	type TestJob,
} from "../../cicd/test-job";
import {
	GITHUB_DOCKER_PIPELINE,
	PIPELINE_FILES,
} from "../../cicd/pipeline-files";
import { getPresetConfig } from "../presets/preset-registry";
import { deployedDockerfile } from "./dockerfile-generator";
import {
	azureBuildSecrets,
	azureUnsetSecrets,
	circleCiBuildSecrets,
	ciSecretOptions,
	describeCiSecrets,
	findRegistry,
	githubBuildSecrets,
} from "../../utils/registry";
import { writeProjectFile, type WrittenFile } from "../../utils/write-file";

export type CIPlatform =
	| "github"
	| "gitlab"
	| "circleci"
	| "jenkins"
	| "bitbucket"
	| "azure"
	| "all";
export type CIStrategy = "basic" | "comprehensive" | "security-focused";

/**
 * Note on naming and scope (see CLI Deployment Hardening Plan §6):
 *
 * This generator is the **CD half** of ExpressoTS' pipeline tooling.
 * It is invoked by `expressots containerize --include-ci` and emits
 * a Docker-centric workflow (build → push → deploy).
 *
 * The **CI half** is `expressots cicd init`, which writes a
 * lint/test/coverage workflow at `.github/workflows/ci.yml` (and
 * the canonical config files for other platforms).
 *
 * On GitHub Actions both files coexist (`ci.yml` + `cd-docker.yml`).
 * Other platforms (GitLab, CircleCI, Jenkins, Bitbucket, Azure)
 * only support a single canonical config file, which both generators
 * write: we print a warning for them.
 */

type GeneratorOptions = {
	environment: string;
	preset: string;
	ciPlatform?: CIPlatform;
	ciStrategy?: CIStrategy;
	includeSecurityScans?: boolean;
	includeE2E?: boolean;
	/** Write files that exist again. */
	force?: boolean;
	[key: string]: any;
};

const PLATFORMS: Record<
	Exclude<CIPlatform, "all">,
	{
		file: string;
		content: (
			options: GeneratorOptions,
			checks: ProjectChecks,
			analysis?: ProjectAnalysis,
		) => string;
	}
> = {
	// File name `cd-docker.yml` makes the CD intent explicit and
	// avoids visual clash with `cicd init`'s `ci.yml`.
	github: {
		file: GITHUB_DOCKER_PIPELINE,
		content: generateGitHubActionsWorkflow,
	},
	gitlab: { file: PIPELINE_FILES.gitlab, content: generateGitLabCIConfig },
	circleci: {
		file: PIPELINE_FILES.circleci,
		content: generateCircleCIConfig,
	},
	jenkins: {
		file: PIPELINE_FILES.jenkins,
		content: generateJenkinsfileConfig,
	},
	bitbucket: {
		file: PIPELINE_FILES.bitbucket,
		content: generateBitbucketPipelinesConfig,
	},
	azure: {
		file: PIPELINE_FILES.azure,
		content: generateAzureDevOpsConfig,
	},
};

export async function generateCIConfig(
	options: GeneratorOptions,
	analysis?: ProjectAnalysis,
): Promise<Array<WrittenFile>> {
	const platform = options.ciPlatform || "github";

	printSection(`📝 Generating CI/CD configuration for ${platform}`);

	const { platforms } = getPresetConfig(options.preset);
	const targets =
		platform === "all"
			? (Object.keys(PLATFORMS) as Array<keyof typeof PLATFORMS>)
			: [platform];
	const files: Array<WrittenFile> = [];
	const checks = findProjectChecks(analysis?.packageManager ?? "npm", {
		coverage: true,
		analysis,
	});
	for (const each of targets) {
		if (each !== "github") {
			printSinglePipelinePlatformWarning(each);
			if (platforms) {
				printWarning(
					`The ${each} pipeline builds for the platform of its machine alone. For both, build with: docker buildx build --platform ${platforms} --push`,
					"containerize",
				);
			}
		}
		const { file, content } = PLATFORMS[each];
		const written = await writeProjectFile(
			file,
			() => content(options, checks, analysis),
			{
				force: options.force,
				uses: [deployedDockerfile(options.environment)],
			},
		);
		files.push(written);
		if (
			each === "github" &&
			options.includeE2E &&
			analysis &&
			written.result !== "kept"
		)
			printEndToEnd(findEndToEnd(analysis));
	}
	if (files.some(({ result }) => result !== "kept")) {
		printProjectChecks(checks, true, "containerize");
		if (checks.job) printTestJob(checks.job);
		describeCiSecrets(analysis?.packageManager ?? "npm").forEach((each) =>
			printBullet(`Secret of the pipeline: ${each}`),
		);
	}
	return files;
}

/**
 * Warn the user that, unlike GitHub Actions (which can host any
 * number of workflow files side-by-side), this platform only
 * supports a single canonical pipeline config, which
 * `expressots cicd init` writes too.
 */
function printSinglePipelinePlatformWarning(platform: CIPlatform): void {
	stdout.write("\n");
	printWarning(
		`${platform} only supports a single canonical pipeline config file.`,
		"cicd",
	);
	printBullet(
		chalk.gray(
			"`expressots cicd init` writes the same file. Prefer it here: it has Docker build/push/deploy too.",
		),
	);
	stdout.write("\n");
}

/** Say what the end-to-end job needs, or why there is none. */
function printEndToEnd(e2e: EndToEnd | undefined): void {
	if (!e2e) return printWarning(NO_END_TO_END, "containerize");
	if (e2e.variables.length > 0) {
		printBullet(
			`Secrets of the end-to-end job, which the application requires: ${e2e.variables.join(", ")}`,
		);
	}
	printBullet(
		"The end-to-end job does not run for a pull request: one from a fork gets no secrets, and none pushes an image.",
	);
}

/** Say what the test job needs. */
function printTestJob({ variables, unread }: TestJob): void {
	if (variables.length > 0) {
		printBullet(
			`Secrets of the test job, which the application requires: ${variables.join(", ")}. ${TEST_VALUES}`,
		);
	}
	printUnread(unread, "containerize");
}

// ==================== GITHUB ACTIONS ====================

function generateGitHubActionsWorkflow(
	options: GeneratorOptions,
	checks: ProjectChecks,
	analysis?: ProjectAnalysis,
): string {
	const includeSecurityScans = scansSecurity(options);
	const e2e =
		options.includeE2E && analysis ? findEndToEnd(analysis) : undefined;
	const nodeVersion = analysis?.nodeVersion || DEFAULT_NODE;
	const packageManager = analysis?.packageManager || "npm";
	const { platforms } = getPresetConfig(options.preset);

	let workflow = `# GitHub Actions: Docker CD Pipeline
# Generated by ExpressoTS CLI (\`expressots containerize --include-ci\`)
#
# Scope: continuous DELIVERY for the Docker image (build, scan,
# push, deploy). For continuous INTEGRATION (lint, unit tests,
# coverage) generate a complementary \`ci.yml\` via:
#     expressots cicd init github

name: Docker Build and Deploy

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]
  workflow_dispatch:

# What a job may do with GITHUB_TOKEN. One that needs more says so itself, and
# then has what it names alone.
permissions:
  contents: read

env:
  DOCKER_IMAGE: expressots-app
  NODE_VERSION: '${nodeVersion}'${githubYarnVariables(packageManager)}

jobs:
`;

	const format = checks.format
		? `
      - name: Check formatting
        run: ${checks.format}
`
		: "";

	// Lint Job
	if (checks.lint) {
		workflow += `  lint:
    name: Code Quality
    runs-on: ubuntu-latest
    
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

${githubSetup(packageManager)}

      - name: Install dependencies
        ${githubInstall(packageManager, getCiInstallCommand(packageManager))}

      - name: Run linter
        run: ${checks.lint}
${format}
`;
	}
	const afterLint = checks.lint ? "\n    needs: lint" : "";

	// Test Job
	workflow += `  test:
    name: Unit Tests
    runs-on: ubuntu-latest${afterLint}
    
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

${githubSetup(packageManager)}

      - name: Install dependencies
        ${githubInstall(packageManager, getCiInstallCommand(packageManager))}
${checks.lint ? "" : format}
${testSteps.github(checks.tests, { plain: "Run unit tests", blank: "\n" })}
${
	checks.coverage
		? `      # Without the upload the pipeline goes on.
      - name: Upload coverage to Codecov
        uses: ${action("codecov/codecov-action")}
        with:
          token: \${{ secrets.CODECOV_TOKEN }}
          files: ./coverage/lcov.info
          fail_ci_if_error: false
        continue-on-error: true

`
		: ""
}`;

	// Security Scan Job
	if (includeSecurityScans) {
		workflow += `  security:
    name: Security Scans
    runs-on: ubuntu-latest${afterLint}
    permissions:
      contents: read
      security-events: write
      # For the upload of a private repository
      actions: read
    
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      # ${INFORMATIVE}
      - name: Run Trivy vulnerability scanner
        uses: ${action("aquasecurity/trivy-action")}
        with:
          scan-type: 'fs'
          scan-ref: '.'
          format: 'sarif'
          output: 'trivy-results.sarif'
        continue-on-error: true

      # A private repository needs GitHub Advanced Security for this. Without
      # the upload the pipeline goes on.
      - name: Upload Trivy results to GitHub Security
        uses: ${action("github/codeql-action/upload-sarif")}
        with:
          sarif_file: 'trivy-results.sarif'
        continue-on-error: true

      # ${INFORMATIVE}
      - name: Run Snyk security scan
        uses: ${action("snyk/actions/node")}
        env:
          SNYK_TOKEN: \${{ secrets.SNYK_TOKEN }}
        with:
          args: --severity-threshold=high
        continue-on-error: true

`;
	}

	// Build and Push Job
	workflow += `  build:
    name: Build and Push Docker Image
    runs-on: ubuntu-latest
    needs: [test${includeSecurityScans ? ", security" : ""}]
    outputs:
      # Without the name: it has a secret in it, and GitHub passes none on.
      digest: \${{ steps.build.outputs.digest }}
    
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

${
	platforms
		? `      - name: Set up QEMU, to build for other platforms
        uses: ${action("docker/setup-qemu-action")}

`
		: ""
}      - name: Set up Docker Buildx
        uses: ${action("docker/setup-buildx-action")}

      - name: Log in to Docker Hub
        uses: ${action("docker/login-action")}
        with:
          username: \${{ secrets.DOCKER_USERNAME }}
          password: \${{ secrets.DOCKER_PASSWORD }}

      - name: Extract metadata
        id: meta
        uses: ${action("docker/metadata-action")}
        with:
          images: \${{ secrets.DOCKER_USERNAME }}/\${{ env.DOCKER_IMAGE }}
          tags: |
            type=ref,event=branch
            type=ref,event=pr
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}
            type=sha,prefix={{branch}}-

      - name: Build and push Docker image
        id: build
        uses: ${action("docker/build-push-action")}
        with:
          context: .
          file: ${deployedDockerfile(options.environment)}${platforms ? `\n          platforms: ${platforms}` : ""}
          push: \${{ github.event_name != 'pull_request' }}
          tags: \${{ steps.meta.outputs.tags }}
          labels: \${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
          build-args: |
            NODE_VERSION=\${{ env.NODE_VERSION }}${githubBuildSecrets(packageManager)}

${
	includeSecurityScans
		? // A pull request pushes no image.
			githubImageScan("github.event_name != 'pull_request'")
				.map((step) => `${step}\n`)
				.join("")
		: ""
}`;

	// E2E Tests Job (if requested)
	if (e2e) {
		const port = analysis?.port ?? 3000;
		const script = [
			...checkVariables(
				e2e.variables,
				"the secrets of the repository, under Actions",
			),
			// Before the start, because the application has a minute to answer.
			'docker pull "$IMAGE"',
			...endToEndScript({
				...e2e,
				start: [
					"docker run --rm",
					`-p ${port}:${port}`,
					...e2e.variables.map((name) => `-e ${name}`),
					'"$IMAGE"',
				].join(" "),
			}),
		];
		workflow += `  # Not for a pull request: one from a fork gets no secrets, which this job
  # needs, and none pushes the image that it starts.
  e2e:
    name: End-to-End Tests
    runs-on: ubuntu-latest
    needs: build
    if: github.event_name != 'pull_request'
    
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Log in to Docker Hub
        uses: ${action("docker/login-action")}
        with:
          username: \${{ secrets.DOCKER_USERNAME }}
          password: \${{ secrets.DOCKER_PASSWORD }}

${githubSetup(packageManager)}

      - name: Install dependencies
        ${githubInstall(packageManager, getCiInstallCommand(packageManager))}

      - name: Start the pushed image and run E2E tests
        run: |
          ${script.join("\n          ")}
        env:
          IMAGE: \${{ secrets.DOCKER_USERNAME }}/\${{ env.DOCKER_IMAGE }}@\${{ needs.build.outputs.digest }}
${e2e.variables.map((name) => `          ${name}: \${{ secrets.${name} }}\n`).join("")}
`;
	}

	// Deploy Job
	workflow += `  deploy:
    name: Deploy to ${options.environment || "production"}
    runs-on: ubuntu-latest
    needs: build
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    environment:
      name: ${options.environment || "production"}
      url: https://\${{ env.DOCKER_IMAGE }}.yourdomain.com
    
    steps:
      - name: Deploy notification
        run: |
          echo "Deploying \${{ env.DOCKER_IMAGE }} to ${options.environment || "production"}"
          echo "Image: \${{ secrets.DOCKER_USERNAME }}/\${{ env.DOCKER_IMAGE }}@\${{ needs.build.outputs.digest }}"

      # Add your deployment steps here:
      # - Deploy to Kubernetes
      # - Deploy to AWS ECS
      # - Deploy to Railway
      # - Deploy to Fly.io
      # - etc.

      - name: Deployment placeholder
        run: |
          echo "Add your deployment commands here"
          echo "Examples:"
          echo "  - kubectl apply -f k8s/"
          echo "  - aws ecs update-service ..."
          echo "  - railway up"
`;

	return workflow;
}

// ==================== GITLAB CI ====================

function generateGitLabCIConfig(
	options: GeneratorOptions,
	checks: ProjectChecks,
	analysis?: ProjectAnalysis,
): string {
	const nodeVersion = analysis?.nodeVersion || DEFAULT_NODE;
	const packageManager = analysis?.packageManager || "npm";
	const includeSecurityScans = scansSecurity(options);
	const installCmd = listInstall(
		"gitlab",
		packageManager,
		ciInstall(packageManager),
	);

	return `# GitLab CI/CD Pipeline
# Generated by ExpressoTS CLI

image: node:${nodeVersion}-alpine

variables:
  DOCKER_IMAGE: expressots-app
  DOCKER_DRIVER: overlay2

stages:${checks.lint ? "\n  - lint" : ""}
  - test${includeSecurityScans ? "\n  - security" : ""}
  - build${includeSecurityScans ? "\n  - scan" : ""}
  - deploy

cache:
  paths:
    - node_modules/
    - .${packageManager}/

${
	checks.lint
		? `# Lint Job
lint:
  stage: lint
  script:
    - ${installCmd}
    - ${checks.lint}
  rules:
    - if: $CI_MERGE_REQUEST_ID
    - if: $CI_COMMIT_BRANCH

`
		: ""
}# Test Job
test:
  stage: test
  script:
    - ${installCmd}
    - ${testSteps.list("gitlab", checks.tests)}
${
	checks.coverage
		? `  coverage: '/All files[^|]*\\|[^|]*\\s+([\\d\\.]+)/'
  artifacts:
    reports:
      coverage_report:
        coverage_format: cobertura
        path: coverage/cobertura-coverage.xml
`
		: ""
}  rules:
    - if: $CI_MERGE_REQUEST_ID
    - if: $CI_COMMIT_BRANCH

${
	includeSecurityScans
		? `# Security Scan Job
security:
  stage: security
  image:
    name: ${image("aquasec/trivy")}
    entrypoint: [""]
  script:
    - trivy fs --severity HIGH,CRITICAL .
  # ${INFORMATIVE}
  allow_failure: true
  rules:
    - if: $CI_MERGE_REQUEST_ID
    - if: $CI_COMMIT_BRANCH

dependency-scanning:
  stage: security
  script:
    - ${installCmd}
    - ${listInstall("gitlab", packageManager, getAuditCommand(packageManager, "moderate"))}
  # ${INFORMATIVE}
  allow_failure: true
  rules:
    - if: $CI_MERGE_REQUEST_ID
    - if: $CI_COMMIT_BRANCH
`
		: ""
}

# Build Docker Image
build:
  stage: build
  image: docker:29
  services:
    - docker:29-dind
  before_script:
    - docker login -u $DOCKER_USERNAME -p $DOCKER_PASSWORD
  script:
    - docker build ${ciSecretOptions(packageManager)}-f ${deployedDockerfile(options.environment)} -t $DOCKER_USERNAME/$DOCKER_IMAGE:$CI_COMMIT_SHORT_SHA .
    - docker tag $DOCKER_USERNAME/$DOCKER_IMAGE:$CI_COMMIT_SHORT_SHA $DOCKER_USERNAME/$DOCKER_IMAGE:latest
    - docker push $DOCKER_USERNAME/$DOCKER_IMAGE:$CI_COMMIT_SHORT_SHA
    - docker push $DOCKER_USERNAME/$DOCKER_IMAGE:latest
  only:
    - main
    - develop

${
	includeSecurityScans
		? gitlabImageScan(
				"$DOCKER_USERNAME/$DOCKER_IMAGE:$CI_COMMIT_SHORT_SHA",
				{ user: "$DOCKER_USERNAME", password: "$DOCKER_PASSWORD" },
				["main", "develop"],
			)
		: ""
}# Deploy Job
deploy:
  stage: deploy
  image: alpine:3
  script:
    - echo "Deploying $DOCKER_USERNAME/$DOCKER_IMAGE:$CI_COMMIT_SHORT_SHA to ${options.environment || "production"}"
    - echo "Add your deployment commands here"
  environment:
    name: ${options.environment || "production"}
    url: https://expressots-app.yourdomain.com
  only:
    - main
`;
}

// ==================== CIRCLECI ====================

function generateCircleCIConfig(
	options: GeneratorOptions,
	checks: ProjectChecks,
	analysis?: ProjectAnalysis,
): string {
	const nodeVersion = analysis?.nodeVersion || DEFAULT_NODE;
	const packageManager = analysis?.packageManager || "npm";
	const scans = scansSecurity(options);
	const pushed = "$DOCKER_LOGIN/expressots-app:$CIRCLE_SHA1";

	return `# CircleCI Configuration
# Generated by ExpressoTS CLI

version: 2.1

orbs:
  node: circleci/node@5.1.0
  docker: circleci/docker@2.4.0

executors:
  node-executor:
    docker:
      - image: ${circleCiNodeImage(nodeVersion)}

jobs:
${
	checks.lint
		? `  lint:
    executor: node-executor
    steps:
      - checkout
${circleCiInstall(packageManager)}      - run:
          name: Run linter
          command: ${checks.lint}

`
		: ""
}  test:
    executor: node-executor
    steps:
      - checkout
${circleCiInstall(packageManager)}${testSteps.circleci(checks.tests)}${
		checks.coverage
			? `      - store_test_results:
          path: ./coverage
      - store_artifacts:
          path: ./coverage
`
			: ""
	}
  build-and-push:
    executor: docker/docker
    steps:
      - checkout
      - setup_remote_docker:
          version: default
      - docker/check
      - docker/build:
          image: $DOCKER_LOGIN/expressots-app
          dockerfile: ${deployedDockerfile(options.environment)}
          tag: latest,$CIRCLE_SHA1${circleCiBuildSecrets(packageManager)}
      - docker/push:
          image: $DOCKER_LOGIN/expressots-app
          tag: latest,$CIRCLE_SHA1

${scans ? circleCiImageScan(pushed) : ""}  deploy:
    executor: node-executor
    steps:
      - checkout
      - run:
          name: Deploy application
          command: |
            echo "Deploying ${pushed} to ${options.environment || "production"}"
            echo "Add your deployment commands here"

workflows:
  version: 2
  build-test-deploy:
    jobs:
${
	checks.lint
		? `      - lint
      - test:
          requires:
            - lint
`
		: "      - test\n"
}      - build-and-push:
          requires:
            - test
          filters:
            branches:
              only:
                - main
                - develop
${
	scans
		? `      - scan-image:
          requires:
            - build-and-push
          filters:
            branches:
              only:
                - main
                - develop
`
		: ""
}      - deploy:
          requires:
            - ${scans ? "scan-image" : "build-and-push"}
          filters:
            branches:
              only: main
`;
}

// ==================== JENKINS ====================

function generateJenkinsfileConfig(
	options: GeneratorOptions,
	checks: ProjectChecks,
	analysis?: ProjectAnalysis,
): string {
	const nodeVersion = analysis?.nodeVersion || DEFAULT_NODE;
	const packageManager = analysis?.packageManager || "npm";

	return emptyYarnVariables(
		`// Jenkinsfile
// Generated by ExpressoTS CLI

pipeline {
    agent any
    
    environment {
        NODE_VERSION = '${nodeVersion}'
        DOCKER_IMAGE = 'expressots-app'
    }
    
    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }
        
        stage('Setup') {
            steps {
                sh 'node --version'
                ${jenkinsInstall(packageManager, ciInstall(packageManager))}
            }
        }
        
${
	checks.lint
		? `        stage('Lint') {
            steps {
                sh '${checks.lint}'
            }
        }
        
`
		: ""
}        stage('Test') {
${jenkinsCredentials(checks.job?.variables)}            steps {
${testSteps.jenkins(checks.tests)}            }
${
	checks.coverage
		? `            post {
                always {
                    // A report that is missing does not stop the pipeline.
                    junit allowEmptyResults: true, testResults: 'coverage/junit.xml'
                    publishHTML([
                        allowMissing: true,
                        alwaysLinkToLastBuild: true,
                        keepAll: true,
                        reportDir: 'coverage/lcov-report',
                        reportFiles: 'index.html',
                        reportName: 'Coverage Report'
                    ])
                }
            }
`
		: ""
}        }
        
${
	scansSecurity(options)
		? `        stage('Security Scan') {
            steps {
                // ${INFORMATIVE}
                ${jenkinsInstall(packageManager, getAuditCommand(packageManager, "moderate"), { orElse: " || true" })}
            }
        }
        
`
		: ""
}${jenkinsImage({
			packageManager,
			branch: "main",
			dockerfile: deployedDockerfile(options.environment),
			scan: scansSecurity(options),
		})}        
        stage('Deploy') {
            when {
                branch 'main'
            }
            steps {
                echo "Deploying \${env.IMAGE} to ${options.environment || "production"}"
                echo 'Add your deployment commands here'
                // sh 'kubectl apply -f k8s/'
                // sh 'helm upgrade --install myapp ./helm-chart'
            }
        }
    }
    
    post {
        success {
            echo 'Pipeline completed successfully!'
        }
        failure {
            echo 'Pipeline failed!'
        }
        always {
            cleanWs()
        }
    }
}
`,
		packageManager,
	);
}

// ==================== BITBUCKET PIPELINES ====================

function generateBitbucketPipelinesConfig(
	options: GeneratorOptions,
	checks: ProjectChecks,
	analysis?: ProjectAnalysis,
): string {
	const nodeVersion = analysis?.nodeVersion || DEFAULT_NODE;
	const packageManager = analysis?.packageManager || "npm";

	return `# Bitbucket Pipelines Configuration
# Generated by ExpressoTS CLI

image: node:${nodeVersion}-alpine

definitions:
  caches:
    npm-cache: ~/.npm
  
  steps:
${
	checks.lint
		? `    - step: &lint
        name: Lint
        caches:
          - npm-cache
        script:
          - ${listInstall("bitbucket", packageManager, ciInstall(packageManager))}
          - ${checks.lint}
    
`
		: ""
}    - step: &test
        name: Test
        caches:
          - npm-cache
        script:
          - ${listInstall("bitbucket", packageManager, ciInstall(packageManager))}
          - ${testSteps.list("bitbucket", checks.tests)}
${checks.coverage ? "        artifacts:\n          - coverage/**\n" : ""}    
    - step: &build-docker
        name: Build and Push Docker Image
        services:
          - docker
        script:
          - docker build ${ciSecretOptions(packageManager)}-f ${deployedDockerfile(options.environment)} -t \${DOCKER_USERNAME}/expressots-app:\${BITBUCKET_COMMIT} .
          - docker tag \${DOCKER_USERNAME}/expressots-app:\${BITBUCKET_COMMIT} \${DOCKER_USERNAME}/expressots-app:latest
          - echo \${DOCKER_PASSWORD} | docker login -u \${DOCKER_USERNAME} --password-stdin
          - docker push \${DOCKER_USERNAME}/expressots-app:\${BITBUCKET_COMMIT}
          - docker push \${DOCKER_USERNAME}/expressots-app:latest
${scansSecurity(options) ? bitbucketImageScan("${DOCKER_USERNAME}/expressots-app:${BITBUCKET_COMMIT}") : ""}    
    - step: &deploy
        name: Deploy
        deployment: ${options.environment || "production"}
        script:
          - echo "Deploying \${DOCKER_USERNAME}/expressots-app:\${BITBUCKET_COMMIT} to ${options.environment || "production"}"
          - echo "Add your deployment commands here"

pipelines:
  default:
${checks.lint ? "    - step: *lint\n" : ""}    - step: *test
  
  branches:
    main:
${checks.lint ? "      - step: *lint\n" : ""}      - step: *test
      - step: *build-docker
      - step: *deploy
    
    develop:
${checks.lint ? "      - step: *lint\n" : ""}      - step: *test
      - step: *build-docker
  
  pull-requests:
    '**':
${checks.lint ? "      - step: *lint\n" : ""}      - step: *test
`;
}

// ==================== AZURE DEVOPS ====================

function generateAzureDevOpsConfig(
	options: GeneratorOptions,
	checks: ProjectChecks,
	analysis?: ProjectAnalysis,
): string {
	const nodeVersion = analysis?.nodeVersion || DEFAULT_NODE;
	const packageManager = analysis?.packageManager || "npm";
	const includeSecurityScans = scansSecurity(options);

	const azureNodeVersion = nodeVersion;
	const azurePackageManager = packageManager;
	const install = azureInstall(packageManager, ciInstall(packageManager));
	const azureEnv = options.environment || "production";

	// Use string concatenation to avoid ESLint escape issues with Azure DevOps $(var) syntax
	const vmImage = "$(vmImageName)";
	const nodeVer = "$(nodeVersion)";
	const sysDir = "$(System.DefaultWorkingDirectory)";
	const dockerReg = "$(dockerRegistryServiceConnection)";
	const dockerImg = "$(dockerImage)";
	const buildId = "$(Build.BuildId)";

	const afterLint = checks.lint ? "\n        dependsOn: Lint" : "";

	let content = `# Azure DevOps Pipeline
# Generated by ExpressoTS CLI

trigger:
  branches:
    include:
      - main
      - develop

pr:
  branches:
    include:
      - main

variables:
  nodeVersion: '${azureNodeVersion}'
  dockerImage: 'expressots-app'
  vmImageName: 'ubuntu-latest'

stages:
  - stage: Build
    displayName: 'Build & Test'
    jobs:
${
	checks.lint
		? `      - job: Lint
        displayName: 'Lint Code'
        pool:
          vmImage: ${vmImage}
        steps:
          - task: NodeTool@0
            displayName: 'Install Node.js'
            inputs:
              versionSpec: '${nodeVer}'
          
${install}
          
          - script: ${checks.lint}
            displayName: 'Run linter'

`
		: ""
}      - job: Test
        displayName: 'Run Tests'${afterLint}
        pool:
          vmImage: ${vmImage}
        steps:
          - task: NodeTool@0
            displayName: 'Install Node.js'
            inputs:
              versionSpec: '${nodeVer}'
          
${install}
          
${testSteps.azure(checks.tests)}${
		checks.coverage
			? `          
          # A report that is not published does not stop the pipeline.
          - task: PublishCodeCoverageResults@1
            displayName: 'Publish code coverage'
            inputs:
              codeCoverageTool: 'Cobertura'
              summaryFileLocation: '${sysDir}/coverage/cobertura-coverage.xml'
            continueOnError: true
`
			: ""
	}
`;

	if (includeSecurityScans) {
		content += `      - job: Security
        displayName: 'Security Scan'${afterLint}
        pool:
          vmImage: ${vmImage}
        steps:
          - task: NodeTool@0
            displayName: 'Install Node.js'
            inputs:
              versionSpec: '${nodeVer}'
          
${install}
          
          # ${INFORMATIVE}
${azureAudit(packageManager, getAuditCommand(packageManager, "high"), "npm audit")}
`;
	}

	content += `      - job: Build
        displayName: 'Build Application'
        dependsOn: Test
        pool:
          vmImage: ${vmImage}
        steps:
          - task: NodeTool@0
            displayName: 'Install Node.js'
            inputs:
              versionSpec: '${nodeVer}'
          
${install}
          
          - script: ${getRunScriptCommand(azurePackageManager, "build")}
            displayName: 'Build application'
          
          - task: PublishBuildArtifacts@1
            displayName: 'Publish artifacts'
            inputs:
              pathToPublish: 'dist'
              artifactName: 'dist'

  - stage: Docker
    displayName: 'Docker Build & Push'
    dependsOn: Build
    condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
    jobs:
      - job: DockerBuild
        displayName: 'Build & Push Docker Image'
        pool:
          vmImage: ${vmImage}
        steps:${azureUnsetSecrets(packageManager)}
          - task: Docker@2
            displayName: 'Build Docker image'
            inputs:
              containerRegistry: '${dockerReg}'
              repository: '${dockerImg}'
              command: 'build'
              Dockerfile: '**/${deployedDockerfile(options.environment)}'
              tags: |
                ${buildId}
                latest${azureBuildSecrets(packageManager)}
          
          - task: Docker@2
            displayName: 'Push Docker image'
            inputs:
              containerRegistry: '${dockerReg}'
              repository: '${dockerImg}'
              command: 'push'
              tags: |
                ${buildId}
                latest
${includeSecurityScans ? `          \n${azureImageScan("dockerImage")}` : ""}
  - stage: Deploy
    displayName: 'Deploy'
    dependsOn: Docker
    condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
    jobs:
      - deployment: Deploy
        displayName: 'Deploy to ${azureEnv}'
        pool:
          vmImage: ${vmImage}
        environment: '${azureEnv}'
        strategy:
          runOnce:
            deploy:
              steps:
                - script: |
                    echo "Deploying ${dockerImg}:${buildId} to ${azureEnv}"
                    echo "Add your deployment commands here"
                  displayName: 'Deploy'
`;

	return emptyYarnVariables(content, packageManager);
}

// ==================== HELPER FUNCTIONS ====================

/** Whether the pipeline scans for weaknesses, by the rule of `cicd` too. */
function scansSecurity(options: GeneratorOptions): boolean {
	return (
		options.includeSecurityScans !== false && options.ciStrategy !== "basic"
	);
}

/**
 * The step that installs the packages on CircleCI. Its orb knows npm and Yarn
 * alone: another name stops the pipeline before its first job. It has other
 * options for Yarn Berry, enables no Corepack, and writes no settings file.
 */
function circleCiInstall(packageManager: string): string {
	return (packageManager === "npm" ||
		(packageManager === "yarn" && !isYarnBerry())) &&
		!findRegistry(packageManager).secrets.some(({ file }) => file)
		? `      - node/install-packages:
          pkg-manager: ${packageManager}
`
		: `      - run:
          name: Install dependencies
          ${circleCiInstallCommand(packageManager, ciInstall(packageManager, { sudo: true }))}
`;
}
