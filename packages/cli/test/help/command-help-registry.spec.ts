/**
 * Unit tests for command help registry lookup and interception.
 */

import { stdout } from "process";
import yargs, { type CommandModule } from "yargs";
import {
	COMMAND_HELP_SPECS,
	resolveCommandHelpSpec,
	tryPrintCommandHelp,
} from "../../src/help/command-help-registry";
import { cicdCommand } from "../../src/cicd";
import { containerize } from "../../src/containerize";
import { costsCommand } from "../../src/costs";
import { devContainerCommand } from "../../src/dev";
import { migrateCommand } from "../../src/migrate";
import { profileCommand } from "../../src/profile";
import { upgradeCommand } from "../../src/upgrade/cli";

describe("help/command-help-registry", () => {
	let writeSpy: jest.SpyInstance;

	beforeEach(() => {
		writeSpy = jest.spyOn(stdout, "write").mockImplementation(() => true);
	});

	afterEach(() => {
		writeSpy.mockRestore();
	});

	describe("resolveCommandHelpSpec", () => {
		it("resolves canonical command names", () => {
			expect(resolveCommandHelpSpec("costs")?.name).toBe("costs");
		});

		it("resolves aliases to the same spec", () => {
			expect(resolveCommandHelpSpec("cost")?.name).toBe("costs");
			expect(resolveCommandHelpSpec("ctr")?.name).toBe("containerize");
		});

		it("returns undefined for unknown commands", () => {
			expect(resolveCommandHelpSpec("unknown")).toBeUndefined();
		});
	});

	it("names every option that the command declares, with its short form", () => {
		const commands: Array<CommandModule<object, never>> = [
			cicdCommand(),
			containerize(),
			costsCommand(),
			devContainerCommand(),
			migrateCommand(),
			profileCommand(),
			upgradeCommand(),
		] as never;
		for (const { command, builder } of commands) {
			const name = String(command).split(" ")[0];
			const spec = resolveCommandHelpSpec(name);
			const parser = yargs([]).help(false).version(false);
			(builder as (y: typeof parser) => unknown)(parser);
			const { key, alias } = (
				parser as unknown as {
					getOptions: () => {
						key: Record<string, unknown>;
						alias: Record<string, Array<string>>;
					};
				}
			).getOptions();
			const positional = String(command).match(/[\w-]+(?=\.*[\]>])/g);
			const declared = Object.keys(key)
				.filter(
					(option) =>
						option.length > 1 &&
						!positional?.some((argument) =>
							[argument, ...(alias[argument] ?? [])].includes(
								option,
							),
						),
				)
				.map((option) =>
					[
						...(alias[option] ?? [])
							.filter((a) => a.length === 1)
							.map((a) => `-${a}`),
						`--${option}`,
					].join(", "),
				);
			const told = spec?.groups
				.filter(({ title }) => title === "Options")
				.flatMap(({ entries }) => entries.map((entry) => entry.name));
			expect([name, told?.sort()]).toEqual([name, declared.sort()]);
		}
	});

	it("says that upgrade writes only with --write", () => {
		tryPrintCommandHelp(["upgrade", "--help"]);
		const output = String(writeSpy.mock.calls[0][0]);
		expect(output).toContain("--write");
		expect(output).toContain(
			"Change the files of the modules that are ready",
		);
		expect(output).toContain("Without --write it only reports");
	});

	describe("tryPrintCommandHelp", () => {
		it("returns false when no command token is present", () => {
			expect(tryPrintCommandHelp(["--help"])).toBe(false);
			expect(writeSpy).not.toHaveBeenCalled();
		});

		it("returns false when help flag is absent", () => {
			expect(tryPrintCommandHelp(["costs", "estimate"])).toBe(false);
		});

		it("returns false for commands without a registered spec", () => {
			expect(tryPrintCommandHelp(["generate", "--help"])).toBe(false);
		});

		it("prints refined help and returns true for registered commands", () => {
			const printed = tryPrintCommandHelp(["cicd", "--help"], "4.0.0");

			expect(printed).toBe(true);
			expect(writeSpy).toHaveBeenCalled();
			const output = String(writeSpy.mock.calls[0][0]);
			expect(output).toContain("cicd");
			expect(output).toContain("CI/CD");
		});

		it("accepts -h as a help flag", () => {
			expect(tryPrintCommandHelp(["migrate", "-h"])).toBe(true);
		});
	});

	it("registers specs for all DevOps commands", () => {
		const names = new Set(COMMAND_HELP_SPECS.map((s) => s.name));
		expect(names.has("costs")).toBe(true);
		expect(names.has("cicd")).toBe(true);
		expect(names.has("migrate")).toBe(true);
		expect(names.has("profile")).toBe(true);
		expect(names.has("containerize")).toBe(true);
		expect(names.has("container-dev")).toBe(true);
		expect(names.has("templates")).toBe(false);
		expect(names.has("dev")).toBe(true);
	});
});
