import { CommandModule } from "yargs";
import { scriptsForm } from "./form";

const scriptsCommand = (): CommandModule => {
	return {
		command: "scripts [scripts..]",
		describe:
			"Run scripts of package.json by name, or pick them from a list",
		builder: (yargs) => {
			return yargs
				.positional("scripts", {
					describe: "The names of the scripts to run, in this order",
					type: "string",
					array: true,
				})
				.epilogue(
					"One that fails does not stop the next. Exit status: that of the first script that failed, 1 for a name that package.json does not have.",
				);
		},
		handler: async (argv) => {
			const scripts = Array.isArray(argv.scripts)
				? argv.scripts.filter((script) => typeof script === "string")
				: [];
			await scriptsForm(scripts);
		},
	};
};

export { scriptsCommand };
