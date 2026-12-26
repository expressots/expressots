import chalk from "chalk";
import inquirer from "inquirer";
import { centerText } from "../../utils/center-text";
import { changePackageName } from "../../utils/change-package-info";
import { printError } from "../../utils/cli-ui";
import { fetchTemplate } from "../../utils/fetch-template";

async function printInfo(providerName: string): Promise<void> {
	console.log("\n");
	console.log(
		"🐎 Provider",
		chalk.green(providerName),
		"created successfully!",
	);
	console.log("🤙 Run the following commands to start the provider:\n");

	console.log(chalk.bold.gray(`$ cd ${providerName}`));

	console.log("\n");
	console.log(chalk.bold.green(centerText("Happy coding!")));
	console.log(
		chalk.bold.gray(
			centerText("Please consider donating to support the project.\n"),
		),
	);
	console.log(
		chalk.bold.white(
			centerText("💖 Sponsor: https://github.com/sponsors/expressots"),
		),
	);
	console.log("\n");
}

interface IExternalProvider {
	providerName: string;
}

export const createExternalProvider = async (
	provider: string,
): Promise<void> => {
	return new Promise<void>(async (resolve, reject) => {
		let providerInfo: IExternalProvider = {} as IExternalProvider;
		providerInfo.providerName = provider;

		if (!provider) {
			providerInfo = await inquirer.prompt<IExternalProvider>([
				{
					type: "input",
					name: "providerName",
					message: "Provider name",
					default: "expressots-provider",
					transformer: (input: string) => {
						return chalk.yellow(chalk.bold(input));
					},
				},
			]);
		}

		try {
			await fetchTemplate("provider", providerInfo.providerName);

			changePackageName({
				directory: providerInfo.providerName,
				name: providerInfo.providerName,
			});

			await printInfo(providerInfo.providerName);

			resolve();
		} catch (err: any) {
			console.log("\n");
			const msg = err?.message ? String(err.message) : String(err);
			const code = err?.code ? ` [${err.code}]` : "";
			if (
				err?.code === "DEST_NOT_EMPTY" ||
				/already exists|not empty/i.test(msg)
			) {
				printError(
					`Target folder "${providerInfo.providerName}" already exists or is not empty`,
					"",
				);
			} else {
				printError(`Failed to scaffold provider${code}: ${msg}`, "");
			}
			reject(err);
		}
	});
};
