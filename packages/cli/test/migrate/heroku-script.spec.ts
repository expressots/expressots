/**
 * The `migrate.js` that `expressots migrate` writes for a Heroku application,
 * run against stand-ins for `heroku`, `flyctl` and `railway`: every variable
 * must arrive as it is, and none may be printed.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StandIns } from "../support/stand-ins";

jest.mock("../../src/templates", () => ({
	// No network: the generators fall back to their own checklist.
	getTemplateManager: () => ({
		fetchMigrationTemplate: () => Promise.reject(new Error("offline")),
	}),
}));

import {
	generateHerokuToFly,
	generateHerokuToRailway,
} from "../../src/migrate/generators";

jest.setTimeout(60_000);

const VARIABLES: Record<string, string> = {
	DOLLAR: "marker$HOME${PATH}$(touch injected)$$",
	BACKTICK: "marker`touch injected`",
	QUOTES: `marker"double" 'single' \\"escaped\\"`,
	SHELL: "marker; touch injected & touch injected | cat > injected",
	WINDOWS: "marker%PATH%^&!PATH!\\",
	SPACES: "  marker with  spaces ",
	LINES: "marker one\nmarker two\r\n\nmarker \\n four\n",
	lower_case: "marker=a=b",
	DASH: "-",
	EMPTY: "",
};

const PLATFORMS = {
	fly: {
		generate: generateHerokuToFly,
		program: "flyctl",
		create: ["apps", "create", "my-app"],
		set: (pair: string) => ["secrets", "set", pair, "--app", "my-app"],
		deploy: ["deploy"],
	},
	railway: {
		generate: generateHerokuToRailway,
		program: "railway",
		create: ["init"],
		set: (pair: string) => ["variables", "set", pair],
		deploy: ["up"],
	},
};
const names = Object.keys(PLATFORMS) as Array<keyof typeof PLATFORMS>;

let root: string;
let project: string;
let bin: string;
let programs: StandIns;

const ENV = { HEROKU_APP_NAME: "old-app", FLY_APP_NAME: "my-app" };

const migrate = (env: NodeJS.ProcessEnv = {}, ...nodeArgs: string[]) =>
	programs.run(
		project,
		process.execPath,
		[...nodeArgs, path.join("migration", "migrate.js")],
		{ ...ENV, ...env },
	);

/** What the platform's CLI was told to do, without the question for its version. */
const commands = (program: string) =>
	programs
		.calls()
		.filter((call) => call.program === program)
		.map(({ args }) => args)
		.filter(([first]) => first !== "version");

const printsConfig = (variables: unknown) =>
	`if (line.includes("config --json --app old-app")) console.log(${JSON.stringify(
		JSON.stringify(variables, null, 2),
	)});`;

/** Everything the script does when all goes well. */
const everything = (
	{ create, set, deploy }: (typeof PLATFORMS)["fly"],
	variables = VARIABLES,
) => [
	create,
	...Object.entries(variables).map(([key, value]) => set(`${key}=${value}`)),
	deploy,
];

beforeEach(() => {
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-migrate-")),
	);
	project = path.join(root, "my project");
	bin = path.join(root, "bin");
	fs.mkdirSync(path.join(project, "migration"), { recursive: true });
	programs = new StandIns(bin);
	jest.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
	jest.restoreAllMocks();
	fs.rmSync(root, { recursive: true, force: true });
});

const generate = (name: keyof typeof PLATFORMS) =>
	PLATFORMS[name].generate(path.join(project, "migration"), {
		from: "heroku",
		to: name,
		includeData: false,
		includeSecrets: true,
		dryRun: false,
		outputDir: "migration",
	});

describe.each(names)("migrate.js from Heroku to %s", (name) => {
	const platform = PLATFORMS[name];
	const { program } = platform;

	beforeEach(() => generate(name));

	it("passes every variable as it is, and prints and stores none", () => {
		programs.add("heroku", printsConfig(VARIABLES));
		// A program that repeats what it is told, on both outputs.
		programs.add(program, "console.log(line); console.error(line);");

		const { status, output } = migrate();

		expect(output).toContain("Migration complete");
		expect(status).toBe(0);
		expect(commands(program)).toEqual(everything(platform));
		expect(output).toContain("Setting DOLLAR...");
		expect(output).not.toContain("marker");
		expect(fs.readdirSync(project)).toEqual(["migration"]);
	});

	it("reads .env.heroku, as `heroku config --shell` writes it", () => {
		programs.add(program);
		// Printed by the quote() of heroku 11.15.0.
		fs.writeFileSync(
			path.join(project, ".env.heroku"),
			[
				"PLAIN=marker",
				"SINGLE='marker $HOME `x` \"y\" \\n'",
				String.raw`DOUBLE="marker 'a' \"b\" \$HOME \`x\` \\n\nlast"`,
				"EMPTY=",
				"",
			].join("\n"),
		);

		const { status, output } = migrate();

		expect(status).toBe(0);
		expect(output).not.toContain("marker");
		expect(commands(program)).toEqual(
			everything(platform, {
				PLAIN: "marker",
				SINGLE: 'marker $HOME `x` "y" \\n',
				DOUBLE: "marker 'a' \"b\" $HOME `x` \\n\nlast",
				EMPTY: "",
			}),
		);
	});

	it("deploys nothing when a variable was not set: it names it and what to run by hand", () => {
		programs.add("heroku", printsConfig(VARIABLES));
		programs.add(
			program,
			`if (/(DOLLAR|LINES)=/.test(line)) { console.error(line); process.exit(3); }`,
		);

		const { status, output } = migrate();

		expect(status).toBe(1);
		expect(output).toContain(`Not set: ${program} ended with 3`);
		expect(output).toMatch(/Not set on \S+: DOLLAR, LINES\n/);
		expect(output).not.toContain("marker");
		expect(output).not.toContain("Migration complete");
		// The other variables are set, and the deployment is left out.
		expect(commands(program)).toEqual(everything(platform).slice(0, -1));
		const quote = process.platform === "win32" ? '"' : "'";
		for (const args of [
			platform.set(`${quote}KEY=value${quote}`),
			platform.deploy,
		])
			expect(output).toContain(`: ${program} ${args.join(" ")}\n`);
	});

	it("does not quote an answer of heroku it cannot read", () => {
		programs.add("heroku", `console.log("marker, not JSON");`);
		programs.add(program);

		const { output } = migrate();

		expect(output).toContain("could not read it");
		expect(output).not.toContain("marker");
	});

	it("fails when the deployment fails", () => {
		programs.add(
			program,
			`if (line === "${platform.deploy}") process.exit(4);`,
		);

		const { status, output } = migrate();

		expect(status).toBe(1);
		expect(output).toContain(`${program} ended with 4`);
	});

	it("says what to install, and runs nothing, without the CLI", () => {
		programs.add("heroku");

		const { status, output } = migrate();

		expect(status).toBe(1);
		expect(output).toContain("CLI required");
		expect(programs.calls()).toEqual([]);
	});

	(process.platform === "win32" ? it.skip : it)(
		"migrate.sh does the same",
		() => {
			programs.add("heroku", printsConfig(VARIABLES));
			programs.add(program);

			const { status } = programs.run(
				path.join(project, "migration"),
				"/bin/sh",
				["migrate.sh"],
				{ ...ENV, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
			);

			expect(status).toBe(0);
			expect(commands(program)).toEqual(everything(platform));
		},
	);
});

/** On other systems the script is told it is on Windows, with a stand-in for cmd.exe. */
describe("migrate.js on Windows", () => {
	const windows = process.platform === "win32";

	const onWindows = () => {
		if (windows) return migrate();
		const preload = path.join(root, "windows.js");
		fs.writeFileSync(
			preload,
			`Object.defineProperty(process, "platform", { value: "win32" });`,
		);
		return migrate({ ComSpec: path.join(bin, "cmd") }, "-r", preload);
	};

	/** A program behind a batch file that is not npm's. */
	const addBatch = (program: string, body = "") => {
		programs.add(program, body);
		fs.writeFileSync(
			path.join(bin, `${program}.cmd`),
			`@"${process.execPath}" "%~dp0${program}" %*\r\n`,
		);
	};

	it("starts the JavaScript file of an npm shim, and another batch file through cmd.exe", async () => {
		await generate("railway");
		addBatch("heroku", printsConfig(VARIABLES));
		if (!windows) programs.add("cmd", printsConfig(VARIABLES));
		programs.add("railway");
		// The last line of what npm writes for `npm i -g @railway/cli`.
		fs.writeFileSync(
			path.join(bin, "railway.cmd"),
			`endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\railway.js" %*\r\n`,
		);

		const { status, output } = onWindows();

		expect(status).toBe(0);
		expect(output).not.toContain("marker");
		expect(commands("railway")).toEqual(everything(PLATFORMS.railway));
		if (!windows)
			expect(commands("cmd")).toContainEqual([
				"/d",
				"/s",
				"/c",
				`""${path.join(bin, "heroku.cmd")}" config --json --app old-app"`,
			]);
	});

	// A stand-in cannot be a real .exe.
	(windows ? it.skip : it)("starts an .exe itself", async () => {
		await generate("fly");
		addBatch("heroku");
		programs.add("cmd", printsConfig(VARIABLES));
		programs.add("flyctl.exe");

		expect(onWindows().status).toBe(0);

		expect(commands("flyctl.exe")).toEqual(everything(PLATFORMS.fly));
	});

	it("gives no batch file a value that cmd.exe would change", async () => {
		await generate("fly");
		const config = printsConfig({ SAFE: "a-b", UNSAFE: "marker&x" });
		addBatch("heroku", config);
		addBatch("flyctl");
		if (!windows) programs.add("cmd", config);

		const { status, output } = onWindows();

		expect(status).toBe(1);
		expect(output).toContain("Not set on Fly.io: UNSAFE\n");
		expect(output).toContain("is a batch file");
		expect(output).toContain('flyctl secrets set "KEY=value" --app my-app');
		expect(JSON.stringify(programs.calls())).not.toContain("marker");
	});
});
