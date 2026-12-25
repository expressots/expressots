import fs from "node:fs";
import path from "node:path";
import { safeSpawnSync } from "../utils/safe-spawn";

/**
 * Yarn 2 and later install without a node_modules folder (Plug'n'Play) unless
 * told otherwise. There, Node 20 and 22 cannot read a TypeScript config of
 * jest or of the CLI.
 */
export const YARNRC = "nodeLinker: node-modules\n";

/**
 * Yarn Classic does not read the file, and the CLI takes it as a sign of
 * Yarn 2 or later, so only those get it. A file that is there stays as it is.
 */
export function writeYarnrc(projectDir: string): void {
	const { stdout } = safeSpawnSync("yarn", ["--version"], {
		cwd: projectDir,
		encoding: "utf8",
	});
	if (!(Number.parseInt(String(stdout ?? ""), 10) >= 2)) return;
	const file = path.join(projectDir, ".yarnrc.yml");
	if (!fs.existsSync(file)) fs.writeFileSync(file, YARNRC, "utf8");
}

/** What to do when Yarn refuses a version for its age, or undefined. */
export function quarantineFix(output: string): string | undefined {
	if (!/quarantined/i.test(output)) return undefined;
	return `Yarn refuses a version that is younger than its npmMinimalAgeGate. Wait until
it is old enough, or list the package that Yarn names in .yarnrc.yml in the
project, then run yarn install there. If Yarn names another one, add it too.
For the packages of ExpressoTS:

npmPreapprovedPackages:
  - "@expressots/*"`;
}
