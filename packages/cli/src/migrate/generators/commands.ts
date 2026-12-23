import {
	detectPackageManagerOrDefault,
	getCiInstallCommand,
	getRunScriptCommand,
} from "../../utils/package-manager-commands";

/**
 * How the target platform builds and starts the project, with the package
 * manager that its lockfile names.
 */
export function getPlatformCommands(): { build: string; start: string } {
	const packageManager = detectPackageManagerOrDefault();
	const install = getCiInstallCommand(packageManager);
	const build = getRunScriptCommand(packageManager, "build");
	return {
		build: `${install} && ${build}`,
		start: getRunScriptCommand(packageManager, "start"),
	};
}
