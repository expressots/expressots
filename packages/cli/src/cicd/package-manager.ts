import fs from "fs";
import {
	getAuditCommand,
	getCiInstallCommand,
	getNamedVersion,
	hasYarnPath,
	isYarnBerry,
} from "../utils/package-manager-commands";
import { unusable } from "../utils/project-values";
import { action } from "./actions";

/** The pnpm of a project that names none, by the version of its lockfile. */
const PNPM_OF_LOCKFILE: Record<string, string> = {
	"5": "7.33.7",
	"6": "8.15.9",
};

/** Reads the lockfiles of pnpm 9 to 12, and runs on Node 18 and later. */
const PNPM = "10.34.10";

/**
 * The version of pnpm to install in an image or a pipeline: the one that the
 * project names, or else a fixed one that reads its lockfile.
 */
export function pnpmVersion(): string {
	const named = getNamedVersion("pnpm");
	if (named) {
		// It stands in a shell command and in YAML.
		if (/^[\w.-]+$/.test(named)) return named;
		throw new Error(
			`${unusable(named, "packageManager in package.json")} Name a version after pnpm@, such as "pnpm@${PNPM}".`,
		);
	}
	if (!fs.existsSync("pnpm-lock.yaml")) return PNPM;
	const [, major] =
		/^lockfileVersion:\s*'?(\d+)/m.exec(
			fs.readFileSync("pnpm-lock.yaml", "utf-8"),
		) ?? [];
	return PNPM_OF_LOCKFILE[major] ?? PNPM;
}

/**
 * The command that brings Yarn Berry, in the version that `packageManager`
 * names. Node 25 and later have no Corepack. The package has a `yarn` and a
 * `pnpm` too, and npm stops where the image has them already: `--force`.
 */
export const corepackSetup = (sudo = ""): string =>
	`command -v corepack || ${sudo}npm install -g --force corepack && ${sudo}corepack enable`;

/** Whether Yarn Classic, which the images have, cannot start the project's. */
const needsCorepack = (packageManager: string): boolean =>
	packageManager === "yarn" && isYarnBerry() && !hasYarnPath();

/**
 * The command that brings the package manager where Node.js is, none for npm.
 * An image of Node.js has Yarn Classic before version 26, and has no other.
 */
export function packageManagerSetup(packageManager: string, sudo = ""): string {
	switch (packageManager) {
		case "pnpm":
			return `${sudo}npm install -g pnpm@${pnpmVersion()}`;
		case "yarn":
			return needsCorepack(packageManager)
				? corepackSetup(sudo)
				: `command -v yarn || ${sudo}npm install -g yarn`;
		case "bun":
			return `${sudo}npm install -g bun`;
		default:
			return "";
	}
}

/**
 * The command that installs the packages of the project on every platform but
 * GitHub, with the package manager first. The user of CircleCI's image, which
 * has Yarn Classic, may not write global packages: `sudo`.
 */
export function ciInstall(
	packageManager: string,
	{ sudo = false } = {},
): string {
	const install = getCiInstallCommand(packageManager);
	const hasIt =
		sudo && packageManager === "yarn" && !needsCorepack(packageManager);
	const setup = hasIt
		? ""
		: packageManagerSetup(packageManager, sudo ? "sudo " : "");
	return setup ? `${setup} && ${install}` : install;
}

/** The audit in a job of its own. It reads the lockfile and installs nothing. */
export function ciAudit(packageManager: string): string {
	return [
		packageManagerSetup(packageManager),
		getAuditCommand(packageManager),
	]
		.filter(Boolean)
		.join(" && ");
}

/** The steps that set up Node.js and the package manager on GitHub. */
export function githubSetup(packageManager: string): string {
	if (packageManager === "bun") {
		return `      - name: Setup Bun
        uses: ${action("oven-sh/setup-bun")}
        with:
          bun-version: latest`;
	}
	const node = `      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: \${{ env.NODE_VERSION }}
          cache: '${packageManager}'`;
	if (needsCorepack(packageManager))
		return `      # Before Node.js, whose step asks Yarn for the packages that it keeps
      - name: Enable Corepack, which brings the Yarn of package.json
        run: ${corepackSetup()}

${node}`;
	if (packageManager !== "pnpm") return node;
	// The action reads `packageManager` itself, and stops for a second version.
	const version = getNamedVersion("pnpm")
		? ""
		: `
        with:
          version: ${pnpmVersion()}`;
	return `      # Before Node.js, whose step looks for the packages that pnpm keeps
      - name: Setup pnpm
        uses: ${action("pnpm/action-setup")}${version}

${node}`;
}
