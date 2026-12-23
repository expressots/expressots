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
		body: "",
		create: [["apps", "create", "my-app"]],
		set: (pair: string) => ["secrets", "set", pair, "--app", "my-app"],
		deploy: ["deploy", "--app", "my-app"],
	},
	railway: {
		generate: generateHerokuToRailway,
		program: "railway",
		// Railway's CLI as its source has it: a service is there after `add`,
		// and a variable needs one.
		body: `
const service = require("path").join(__dirname, "service");
const has = require("fs").existsSync(service);
if (args[0] === "add") {
	if (process.stdout.isTTY || process.stdin.isTTY) process.exit(90);
	require("fs").writeFileSync(service, args[2]);
}
if (args[0] === "variables" && !has) process.exit(91);
`,
		create: [
			["variables", "--service", "old-app"],
			["init"],
			["add", "--service", "old-app"],
		],
		set: (pair: string) => [
			"variables",
			"set",
			pair,
			"--service",
			"old-app",
		],
		deploy: ["up", "--service", "old-app"],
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
	...create,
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
		programs.add(
			program,
			`${platform.body}console.log(line); console.error(line);`,
		);

		const { status, output } = migrate();

		expect(output).toContain("Migration complete");
		expect(status).toBe(0);
		expect(commands(program)).toEqual(everything(platform));
		expect(output).toContain("Setting DOLLAR...");
		expect(output).not.toContain("marker");
		expect(fs.readdirSync(project)).toEqual(["migration"]);
	});

	it("reads .env.heroku, as `heroku config --shell` writes it", () => {
		programs.add(program, platform.body);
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
		expect(output).toContain("the Heroku CLI is not installed");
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
			`${platform.body}if (/(DOLLAR|LINES)=/.test(line)) { console.error(line); process.exit(3); }`,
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

	it.each([
		[
			"fails",
			`if (args[0] === "config") process.exit(2);`,
			"heroku ended with 2",
		],
		[
			"is not JSON",
			`console.log("marker, not JSON");`,
			"the answer of heroku is not the JSON",
		],
		[
			"is not an object",
			`console.log("null");`,
			"the answer of heroku is not the JSON",
		],
		[
			"is a list",
			`console.log('["marker"]');`,
			"the answer of heroku is not the JSON",
		],
	])(
		"creates and deploys nothing when the answer of heroku %s",
		(_, body, why) => {
			programs.add("heroku", body);
			programs.add(program, platform.body);

			const { status, output } = migrate();

			expect(status).toBe(1);
			expect(commands(program)).toEqual([]);
			expect(output).toContain(
				`Could not read the variables of old-app: ${why}`,
			);
			expect(output).toContain("heroku login");
			expect(output).toContain("heroku apps:info --app old-app\n");
			expect(output).toContain(
				"heroku config --shell --app old-app > .env.heroku\n",
			);
			expect(output).not.toContain("marker");
		},
	);

	it("asks for the name of the application when it was not given", () => {
		programs.add("heroku", `if (args[0] === "config") process.exit(1);`);
		programs.add(program, platform.body);

		const { status, output } = migrate({ HEROKU_APP_NAME: "" });

		expect(status).toBe(1);
		expect(output).toContain("Set the variable HEROKU_APP_NAME");
		expect(commands(program)).toEqual([]);
	});

	it.each([
		["no .env.heroku", undefined],
		// What the shell leaves when `heroku config --shell` fails.
		["an empty .env.heroku", ""],
		["a file of another form", "=== old-app Config Vars\nA: marker\n"],
	])(
		"creates and deploys nothing without the Heroku CLI and with %s",
		(_, content) => {
			programs.add(program, platform.body);
			if (content !== undefined)
				fs.writeFileSync(path.join(project, ".env.heroku"), content);

			const { status, output } = migrate();

			expect(status).toBe(1);
			expect(commands(program)).toEqual([]);
			expect(output).toContain("npm install -g heroku");
			expect(output).toContain("Nothing was created or deployed");
			expect(output).not.toContain("marker");
		},
	);

	it.each([
		["has no =", "marker", 'there is no "="'],
		["has a space in the name", "MY KEY=marker", "not the name"],
		["is a shell command", "export KEY=marker", "not the name"],
		["has a name with a digit first", "1KEY=marker", "not the name"],
		["opens a quote that stays open", "KEY='marker", "starts with a quote"],
		["escapes the last quote", String.raw`KEY="marker\"`, "starts with a"],
		["has more after the quote", 'KEY="marker" # x', "starts with a quote"],
	])(
		"creates and deploys nothing when a line of .env.heroku %s",
		(_, line, why) => {
			programs.add(program, platform.body);
			fs.writeFileSync(
				path.join(project, ".env.heroku"),
				["# marker", "", "GOOD=marker", line, "LAST=marker", ""].join(
					"\r\n",
				),
			);

			const { status, output } = migrate();

			expect(status).toBe(1);
			expect(commands(program)).toEqual([]);
			expect(output).toContain(`  Line 4: `);
			expect(output).toContain(why);
			expect(output.match(/Line \d+/g)).toHaveLength(1);
			expect(output).toContain("Nothing was created or deployed");
			expect(output).toContain("npm install -g heroku");
			// Neither the values nor the names of the file.
			expect(output).not.toMatch(/marker|KEY=[^v]|MY KEY|GOOD|LAST/);
		},
	);

	it("names every line of a value over several lines", () => {
		programs.add(program, platform.body);
		fs.writeFileSync(
			path.join(project, ".env.heroku"),
			"A=marker\nPEM='marker\nmarker/+\nmarker'\n",
		);

		const { status, output } = migrate();

		expect(status).toBe(1);
		expect(commands(program)).toEqual([]);
		expect(output.match(/Line \d+/g)).toEqual([
			"Line 2",
			"Line 3",
			"Line 4",
		]);
		expect(output).not.toContain("marker");
	});

	it("reads .env.heroku with comments, empty lines and a byte order mark", () => {
		programs.add(program, platform.body);
		fs.writeFileSync(
			path.join(project, ".env.heroku"),
			"\uFEFFA=marker\r\n\r\n  \t\r\n# no variable\r\n  # nor this\r\nB='it''s'",
		);

		expect(migrate().status).toBe(0);

		expect(commands(program)).toEqual(
			everything(platform, { A: "marker", B: "it''s" }),
		);
	});

	it("does not mind .env.heroku when Heroku answers", () => {
		programs.add("heroku", printsConfig({ A: "marker" }));
		programs.add(program, platform.body);
		fs.writeFileSync(path.join(project, ".env.heroku"), "marker\n");

		expect(migrate().status).toBe(0);

		expect(commands(program)).toEqual(
			everything(platform, { A: "marker" }),
		);
	});

	it("deploys an application that has no variables, and says so", () => {
		programs.add("heroku", printsConfig({}));
		programs.add(program, platform.body);

		const { status, output } = migrate();

		expect(status).toBe(0);
		expect(output).toContain("old-app has no variables");
		expect(commands(program)).toEqual(everything(platform, {}));
	});

	it("fails when the deployment fails", () => {
		programs.add("heroku", printsConfig(VARIABLES));
		programs.add(
			program,
			`${platform.body}if (line === "${platform.deploy.join(" ")}") process.exit(4);`,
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
			programs.add(program, platform.body);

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

describe("the service of the Railway project", () => {
	const { body } = PLATFORMS.railway;
	const railway = () => commands("railway").map((args) => args.join(" "));

	beforeEach(async () => {
		await generate("railway");
		programs.add("heroku", printsConfig({ A: "marker" }));
	});

	it("a second run goes on with the project of the first", () => {
		// The first run stops at the variable.
		programs.add(
			"railway",
			`${body}if (args[1] === "set") process.exit(3);`,
		);
		expect(migrate().status).toBe(1);
		const first = railway().length;
		programs.add("railway", body);

		expect(migrate().status).toBe(0);

		expect(railway().slice(first)).toEqual([
			"variables --service old-app",
			"variables set A=marker --service old-app",
			"up --service old-app",
		]);
	});

	it.each([
		["init", ["variables --service old-app", "init"]],
		[
			"add",
			["variables --service old-app", "init", "add --service old-app"],
		],
	])("stops before the variables when `%s` fails", (failing, ran) => {
		programs.add(
			"railway",
			`if (args[0] === "${failing}") {
	console.error("the reason");
	process.exit(5);
}
${body}`,
		);

		const { status, output } = migrate();

		expect(status).toBe(1);
		expect(railway()).toEqual(ran);
		expect(output).toContain("the reason");
		expect(output).toContain("railway ended with 5");
		expect(output).toContain("un this script again");
		if (failing === "add")
			expect(output).toContain(
				"asked for a variable: railway add --service old-app\n",
			);
	});

	it("passes a name with shell characters as it is, and quotes it by hand", () => {
		const name = "it's $(touch injected)";
		programs.add("heroku", `if (args[0] === "config") console.log("{}");`);
		programs.add(
			"railway",
			`if (args[0] === "add") process.exit(5);${body}`,
		);

		const { output } = migrate({ HEROKU_APP_NAME: name });

		expect(commands("railway")).toContainEqual(["add", "--service", name]);
		expect(output).toContain(
			process.platform === "win32"
				? `railway add --service "${name}"\n`
				: `railway add --service 'it'\\''s $(touch injected)'\n`,
		);
		expect(fs.existsSync(path.join(project, "injected"))).toBe(false);
	});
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
		programs.add("railway", PLATFORMS.railway.body);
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
