import { Argv, CommandModule } from "yargs";
import { containerizeProject } from "./form";

type CommandModuleArgs = Record<string, never>;

const containerize = (): CommandModule<CommandModuleArgs, any> => {
	return {
		command: "containerize [target] [environment]",
		describe:
			"Generate container configurations for your ExpressoTS application.",
		aliases: ["ctr"],
		builder: (yargs: Argv): Argv => {
			yargs.positional("target", {
				choices: ["docker", "kubernetes", "k8s", "compose"] as const,
				describe: "Target platform for containerization",
				type: "string",
				default: "docker",
			});

			yargs.positional("environment", {
				choices: [
					"development",
					"staging",
					"production",
					"all",
				] as const,
				describe: "Target environment",
				type: "string",
				alias: "env",
				default: "production",
			});

			yargs.option("preset", {
				choices: [
					"minimal",
					"secure",
					"fast-startup",
					"multi-arch",
					"standard",
				] as const,
				describe: "Container preset, for production and staging",
				type: "string",
				default: "standard",
				// Before yargs compares it with the choices.
				coerce: (preset: string) => {
					if (preset === "dev")
						throw new Error(
							'The preset "dev" has been removed. For an image to develop in, use "expressots containerize docker development".',
						);
					return preset;
				},
			});

			yargs.option("analyze", {
				describe: "Analyze project before generating",
				type: "boolean",
				default: true,
			});

			yargs.option("skip-compose", {
				describe: "Skip docker-compose.yml generation",
				type: "boolean",
				default: false,
			});

			yargs.option("include-ci", {
				describe:
					"Include CI/CD pipeline configuration, for the scripts that package.json has",
				type: "boolean",
				default: false,
			});

			yargs.option("ci-platform", {
				choices: [
					"github",
					"gitlab",
					"circleci",
					"jenkins",
					"bitbucket",
					"azure",
					"all",
				] as const,
				describe: "CI/CD platform to generate configuration for",
				type: "string",
				default: "github",
			});

			yargs.option("ci-strategy", {
				choices: [
					"basic",
					"comprehensive",
					"security-focused",
				] as const,
				describe:
					"CI/CD pipeline strategy; basic has no security scans",
				type: "string",
				default: "comprehensive",
			});

			yargs.option("include-security-scans", {
				describe:
					"Include security scanning (Trivy, Snyk). A critical weakness of the pushed image stops the pipeline when a newer version fixes it",
				type: "boolean",
				default: true,
			});

			yargs.option("include-e2e", {
				describe: "Include end-to-end tests in CI pipeline",
				type: "boolean",
				default: false,
			});

			yargs.option("force", {
				describe:
					"Write files that exist again, and lose the changes in them",
				type: "boolean",
				default: false,
			});

			return yargs;
		},
		handler: async ({
			target,
			environment,
			preset,
			analyze,
			skipCompose,
			includeCi,
			ciPlatform,
			ciStrategy,
			includeSecurityScans,
			includeE2e,
			force,
		}) => {
			await containerizeProject({
				target,
				environment,
				preset,
				analyze,
				skipCompose,
				includeCi,
				ciPlatform,
				ciStrategy,
				includeSecurityScans,
				includeE2E: includeE2e,
				force,
			});
		},
	};
};

export { containerize };
