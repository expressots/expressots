import fs from "fs";
import os from "os";
import path from "path";
import { BUNDLE_VERSION } from "../utils/version";
import { printError, printKeyValue, printSection } from "../utils/cli-ui";

function getInfosFromPackage() {
	try {
		// Get the absolute path of the input directory parameter
		const absDirPath = path.resolve();
		// Load the package.json file
		const packageJsonPath = path.join(absDirPath, "package.json");

		const fileContents = fs.readFileSync(packageJsonPath, "utf-8");
		const packageJson = JSON.parse(fileContents);

		printSection("📦 Project");
		const { name, description, version, author } = packageJson;
		for (const [key, value] of [
			["Name", name],
			["Description", description],
			["Version", version],
			// npm takes an object too: { name, email, url }.
			["Author", author?.name ?? author],
		])
			if (value && typeof value === "string") printKeyValue(key, value);
	} catch (error) {
		printError(
			"No project information available.",
			"package.json not found!",
		);
	}
}

export const infoForm = async (): Promise<void> => {
	getInfosFromPackage();

	printSection("💻 System");
	printKeyValue("OS", `${os.type()} ${os.release()} (${os.arch()})`);
	printKeyValue("Node.js", process.version);
	printKeyValue("CLI", BUNDLE_VERSION);
	console.log("");
};
