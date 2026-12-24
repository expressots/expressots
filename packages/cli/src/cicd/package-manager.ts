import fs from "fs";
import {
	getAuditCommand,
	getCiInstallCommand,
} from "../utils/package-manager-commands";
import { action } from "./actions";

/** The pnpm of a project that names none, by the version of its lockfile. */
const PNPM_OF_LOCKFILE: Record<string, string> = {
	"5": "7.33.7",
	"6": "8.15.9",
};

/** Reads the lockfiles of pnpm 9 to 12, and runs on Node 18 and later. */
const PNPM = "10.34.10";

/** The pnpm that package.json asks for in `packageManager`, if it does. */
function namedPnpm(): string | undefined {
	if (!fs.existsSync("package.json")) return undefined;
	const { packageManager } = JSON.parse(
		fs.readFileSync("package.json", "utf-8"),
	);
	// A hash may follow the version, which npm does not know.
	return /^pnpm@([^+]+)/.exec(String(packageManager))?.[1];
}

/**
 * The version of pnpm to install in an image or a pipeline: the one that the
 * project names, or else a fixed one that reads its lockfile.
 */
export function pnpmVersion(): string {
	const named = namedPnpm();
	if (named) return named;
	if (!fs.existsSync("pnpm-lock.yaml")) return PNPM;
	const [, major] =
		/^lockfileVersion:\s*'?(\d+)/m.exec(
			fs.readFileSync("pnpm-lock.yaml", "utf-8"),
		) ?? [];
	return PNPM_OF_LOCKFILE[major] ?? PNPM;
}

/**
 * The command that brings the package manager where Node.js is, none for npm.
 * An image of Node.js has Yarn Classic before version 26, and has no other.
 */
export function packageManagerSetup(packageManager: string): string {
	switch (packageManager) {
		case "pnpm":
			return `npm install -g pnpm@${pnpmVersion()}`;
		case "yarn":
			return "command -v yarn || npm install -g yarn";
		case "bun":
			return "npm install -g bun";
		default:
			return "";
	}
}

/**
 * The command that installs the packages of the project on every platform but
 * GitHub, with the package manager first. The user of CircleCI's image, which
 * has Yarn, may not write global packages: `sudo`.
 */
export function ciInstall(
	packageManager: string,
	{ sudo = false } = {},
): string {
	const setup = packageManagerSetup(packageManager);
	const install = getCiInstallCommand(packageManager);
	if (!setup || (sudo && packageManager === "yarn")) return install;
	return `${sudo ? "sudo " : ""}${setup} && ${install}`;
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
	if (packageManager !== "pnpm") return node;
	// The action reads `packageManager` itself, and stops for a second version.
	const version = namedPnpm()
		? ""
		: `
        with:
          version: ${pnpmVersion()}`;
	return `      # Before Node.js, whose step looks for the packages that pnpm keeps
      - name: Setup pnpm
        uses: ${action("pnpm/action-setup")}${version}

${node}`;
}
