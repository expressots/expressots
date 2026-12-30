/**
 * Which settings of a registry come into a build: the root's file that the
 * install reads, while it has no token, and no other in any folder.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";
import { findRegistry } from "../../src/utils/registry";

const FILES = [".npmrc", ".yarnrc", ".yarnrc.yml", "bunfig.toml"];
/** Each package manager with its lock file and the files that it reads. */
const MANAGERS = [
	["npm", "package-lock.json", [".npmrc"]],
	["pnpm", "pnpm-lock.yaml", [".npmrc"]],
	["yarn", "yarn.lock", [".npmrc", ".yarnrc"]],
	["berry", "yarn.lock", [".yarnrc.yml"]],
	["bun", "bun.lock", [".npmrc", "bunfig.toml"]],
] as const;
const IGNORES = [".dockerignore"];
const TOKEN = "fake-0123456789";
/** A line of each file with a token. */
const LINES: Record<string, (token: string) => string> = {
	".npmrc": (token) => `//npm.example.test/:_authToken=${token}`,
	".yarnrc": (token) => `"//npm.example.test/:_authToken" "${token}"`,
	".yarnrc.yml": (token) => `npmAuthToken: "${token}"`,
	"bunfig.toml": (token) =>
		`install.registry = { url = "https://npm.example.test", token = "${token}" }`,
};

const MAIN = `import { bootstrap } from "@expressots/core";
bootstrap(App, { envFileConfig: { files: { development: ".env" } } });
`;

let root: string;
let previous: string;
let output: string;

const write = (name: string, text: string): void => {
	fs.mkdirSync(path.dirname(name), { recursive: true });
	fs.writeFileSync(name, text);
};

/** Whether a build has a file, by Docker's rules: the last line that fits it counts. */
function comesIn(ignore: string, file: string): boolean {
	let isIn = true;
	for (const line of fs.readFileSync(ignore, "utf-8").split("\n")) {
		if (!line || line.startsWith("#")) continue;
		const pattern = line
			.replace(/^!/, "")
			.replace(/^\/|\/$/g, "")
			.replace(/[.+^${}()|\\]/g, "\\$&")
			.replace(/\*\*\/|\*/g, (stars) =>
				stars === "*" ? "[^/]*" : "(?:.*/)?",
			);
		// One that fits a folder fits all that is in it.
		if (new RegExp(`^${pattern}(?:/|$)`).test(file))
			isIn = line.startsWith("!");
	}
	return isIn;
}

const containerize = (more = {}): Promise<void> =>
	containerizeProject({
		target: "docker",
		preset: "standard",
		environment: "all",
		analyze: true,
		...more,
	} as Parameters<typeof containerizeProject>[0]);

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-registry-files-")),
	);
	process.chdir(root);
	output = "";
	const keep = (...text: Array<unknown>): boolean => {
		output += `${text.join(" ")}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	for (const name of ["log", "warn", "error"] as const)
		jest.spyOn(console, name).mockImplementation(keep);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe.each(MANAGERS)("a build with %s", (manager, lockfile, own) => {
	const name = manager === "berry" ? "yarn" : manager;

	beforeEach(() => {
		write(
			"package.json",
			JSON.stringify({
				name: "shop",
				scripts: { build: "tsc", dev: "expressots dev" },
				...(name === "yarn"
					? {
							packageManager:
								manager === "berry"
									? "yarn@4.9.2"
									: "yarn@1.22.22",
						}
					: {}),
			}),
		);
		write(lockfile, "");
		write("src/main.ts", MAIN);
		write(".env", "A=1\n");
	});

	const others = FILES.filter((file) => !own.some((mine) => mine === file));
	it.each(others)("leaves out %s, which it does not read", async (file) => {
		write(file, `${LINES[file](TOKEN)}\n`);
		await containerize();
		for (const ignore of IGNORES) expect(comesIn(ignore, file)).toBe(false);
	});

	it("leaves out the files of every folder below the root", async () => {
		await containerize();
		for (const ignore of IGNORES)
			for (const folder of ["src", "packages/a", ".docker-deps/lib"])
				for (const file of FILES)
					expect([
						folder,
						file,
						comesIn(ignore, `${folder}/${file}`),
					]).toEqual([folder, file, false]);
	});

	it("has the root's file with a variable, or with settings alone", async () => {
		for (const token of ["${NPM_TOKEN}", undefined]) {
			for (const file of own)
				write(
					file,
					token
						? // The one form of a variable in bunfig.toml
							`${LINES[file](file === "bunfig.toml" ? "$NPM_TOKEN" : token)}\n`
						: "# Settings of the shop\n",
				);
			await containerize({ force: true });
			for (const ignore of IGNORES)
				for (const file of own)
					expect(comesIn(ignore, file)).toBe(true);
		}
	});

	it.each(own)(
		"takes a token in a comment of %s for one in use",
		async (file) => {
			write(file, `# ${LINES[file](TOKEN)}\n`);
			if (manager === "berry") {
				await expect(containerize()).rejects.toThrow(
					"has a token in it, in a setting or in a comment",
				);
				expect(fs.existsSync("Dockerfile")).toBe(false);
				return;
			}
			await containerize();
			for (const ignore of IGNORES) {
				expect(comesIn(ignore, file)).toBe(false);
				for (const mine of own)
					expect(comesIn(ignore, mine)).toBe(mine !== file);
			}
			const secrets = findRegistry(name).secrets.map(
				(secret) => secret.file,
			);
			expect(secrets).toEqual([file]);
			for (const dockerfile of ["Dockerfile", "Dockerfile.development"])
				expect(fs.readFileSync(dockerfile, "utf-8")).toContain(
					`target=/app/${file} `,
				);
		},
	);
});

describe("a project with npm", () => {
	beforeEach(() => {
		write("package.json", '{ "name": "shop" }');
		write("package-lock.json", "{}");
		write("src/main.ts", MAIN);
		write(".env", "A=1\n");
	});

	it("leaves out .pnpmrc in every folder", async () => {
		await containerize();
		for (const file of [".pnpmrc", "packages/a/.pnpmrc"])
			expect(comesIn(IGNORES[0], file)).toBe(false);
	});

	it("says that a kept Dockerfile has the variable as ARG or ENV", async () => {
		write(".npmrc", `${LINES[".npmrc"]("${NPM_TOKEN}")}\n`);
		await containerize();
		const text = fs.readFileSync("Dockerfile", "utf-8");
		const why =
			"Dockerfile was kept, and names NPM_TOKEN as ARG or ENV, which an image keeps.";
		output = "";
		await containerize();
		expect(output).not.toContain(why);
		for (const line of ["ARG NPM_TOKEN", "ENV NPM_TOKEN=$X"]) {
			write("Dockerfile", `${text}\n${line}\n`);
			output = "";
			await containerize();
			expect(output).toContain(why);
		}
	});

	it("says that kept files let in a token that came later, until --force", async () => {
		await containerize();
		write(".npmrc", `; ${LINES[".npmrc"](TOKEN)}\n`);
		output = "";
		await containerize();
		for (const ignore of IGNORES) {
			expect(comesIn(ignore, ".npmrc")).toBe(true);
			expect(output).toContain(
				`${ignore} was kept, and does not leave out .npmrc, so the token in it comes into the image.`,
			);
		}
		await containerize({ force: true });
		output = "";
		await containerize();
		expect(output).not.toContain("does not leave out");
	});

	it("does not ask the ignore file for a variable", async () => {
		write(".npmrc", `${LINES[".npmrc"]("${NPM_TOKEN}")}\n`);
		await containerize();
		output = "";
		await containerize();
		expect(output).toContain("Kept .dockerignore");
		expect(output).not.toContain("for the registry. Write it again");
	});

	it.each([
		["# //a.test/:_authToken=word", true],
		["save-exact=true ; //a.test/:_authToken=word", true],
		["#_password = d29yZA==", true],
		["# registry=https://me:word@a.test/", true],
		['; "//a.test/:_authToken" "word"', true],
		["# NPM_TOKEN=word", true],
		["# old one: npm_FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE", true],
		["# token: _authToken=word", true],
		["# //a.test/:_authToken=${NPM_TOKEN}", false],
		["# //a.test/:_authToken=$NPM_TOKEN", false],
		["# //a.test/:_authToken=${NPM_TOKEN:-${OTHER}}", false],
		["# registry=https://${USER}:${PASS}@a.test/", false],
		["# The _authToken is set in the pipeline", false],
		["# Token: ask the team that runs the registry", false],
		["# See https://a.test/docs#token", false],
	])("reads the comment %s", (line, isToken) => {
		write(".npmrc", `${line}\n`);
		expect(findRegistry("npm").secrets.map(({ id }) => id)).toEqual(
			isToken ? ["npmrc"] : [],
		);
	});
});
