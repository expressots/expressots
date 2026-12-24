/**
 * The variables that an application needs, found in the source of a project
 * that is never run, and the Compose file that asks for them.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { findRequiredVariables } from "../../src/containerize/analyzers/required-variables";
import { containerizeProject } from "../../src/containerize/form";

const TEMPLATES = path.resolve(__dirname, "../../../../templates");

let root: string;
let previous: string;
let output: string;

const put = (name: string, content: string) => {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};
const env = (code: string) =>
	put(
		"src/env.ts",
		`import { defineEnv } from "@expressots/core/next";\nimport { z } from "zod";\n${code}`,
	);
const main = (code: string) =>
	put("src/main.ts", `import { bootstrap } from "@expressots/core";\n${code}`);

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-required-")));
	process.chdir(root);
	fs.writeFileSync("package.json", "{}");
	output = "";
	const keep = (text: unknown) => {
		output += `${text}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	jest.spyOn(console, "log").mockImplementation(keep);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe("findRequiredVariables", () => {
	it.each([
		["application", []],
		["application-with-events", []],
		["micro", []],
		["v5-preview", ["ADMIN_TOKEN", "MEMBER_TOKEN"]],
	])("reads templates/%s", (template, names) => {
		expect(findRequiredVariables(path.join(TEMPLATES, template))).toEqual({
			names,
			unread: [],
		});
	});

	it.each([
		["a chain", "z.string().min(32).max(64)", true],
		["a format", "z.url()", true],
		["a number", "z.coerce.number().int()", true],
		["an enum", 'z.enum(["a", "b"])', true],
		["a transform", 'z.string().transform((text) => text.split(","))', true],
		["a chain on more lines", "z\n\t\t.string()\n\t\t.min(1)", true],
		["a type after it", "z.string() as z.ZodString", true],
		["quotes and brackets in a pattern", "z.string().regex(/^[\"'(]\\/\\/{2}/)", true],
		["null, which no variable is", "z.string().nullable()", true],
		["a default", 'z.string().default("optional")', false],
		["a default before a check", "z.coerce.number().default(1).refine(isOdd)", false],
		["optional", "z.string().optional()", false],
		["optional around it", "z.optional(z.string())", false],
		["a fallback", 'z.enum(["a"]).catch("a")', false],
		["a comment", "z.string() /* .optional() */", true],
		["a text", 'z.string().describe("z.optional()")', true],
		["another schema or", "z.string().or(z.undefined())", undefined],
		["a union", "z.union([z.string(), z.undefined()])", undefined],
		["a text of anything", "z.coerce.string()", undefined],
		["a function", "secret()", undefined],
		["a condition", "isProduction ? z.string() : z.string().optional()", undefined],
		["a name that is not in the source", "imported", undefined],
	])("v5: %s", (_, schema, needed) => {
		env(`defineEnv(z.object({ FIRST: ${schema}, LAST: z.string() }));`);
		expect(findRequiredVariables()).toEqual({
			names: needed ? ["FIRST", "LAST"] : ["LAST"],
			unread: needed === undefined ? ["FIRST in src/env.ts"] : [],
		});
	});

	it("v5: follows constants, also in other files", () => {
		put(
			"src/config/common.ts",
			`import { z } from "zod";
const secret = z.string().min(32)
export const PORT = z.coerce.number();
export const common = z.object({ "API_KEY": secret, LEVEL: secret.optional(), SALT: secret.max(64) });
export const more = { REGION: z.string() };`,
		);
		env(`import { common, more, PORT } from "./config/common";
const schema = common.extend({ ...more, PORT, API_KEY: z.string().optional() }).strict();
export const env = defineEnv(schema);
defineEnv(z.object({ ...common.shape, ZONE: z.url() }), process.env);`);
		expect(findRequiredVariables()).toEqual({
			names: ["SALT", "REGION", "PORT", "API_KEY", "ZONE"],
			unread: [],
		});
	});

	it.each([
		["another method", "z.object({ A: z.string() }).partial()"],
		["a schema that is made", "makeSchema()"],
		["a schema of another library", 'type({ A: "string" })'],
		["another source", "z.object({ A: z.string() }), bindings"],
		["a schema that names itself", "schema"],
	])("v5: does not guess: %s", (_, code) => {
		env(`const schema = schema;\ndefineEnv(${code});`);
		expect(findRequiredVariables()).toEqual({
			names: [],
			unread: ["the schema of defineEnv() in src/env.ts"],
		});
	});

	it("v5: names a part of a schema that it does not read, without what is in it", () => {
		env('defineEnv(z.object({ ...shared, ...make("s1"), [NAME]: z.string().default("s2"), A: z.string() }));');
		expect(findRequiredVariables()).toEqual({
			names: ["A"],
			unread: ["...shared in src/env.ts", "...make in src/env.ts", "[NAME] in src/env.ts"],
		});
	});

	it("v5: ends where constants of the same names lead in a circle", () => {
		put("src/other.ts", "const b = a.max(2);\nconst more = { ...rest, ...rest };\nconst schema = base.extend({});");
		env(`const a = b.max(1);
const rest = { ...more, ...more };
const base = schema.extend({});
defineEnv(z.object({ A: a, ...rest }));
defineEnv(schema);`);
		const { names, unread } = findRequiredVariables();
		expect(names).toEqual([]);
		expect(unread).toContain("A in src/env.ts");
		expect(unread).toContain("the schema of defineEnv() in src/env.ts");
	});

	it.each([
		["a list", '{ envFileConfig: { required: ["A", \'B\'] } }', ["A", "B"]],
		["a list with a comment", '{ envFileConfig: { required: ["A", /* "X", */ "B"] } }', ["A", "B"]],
		["constants", "options", ["A", "B"]],
		["no list", "{ envFileConfig: { files: {} } }", []],
		["no config", "{ port: 3000 }", []],
	])("v4: %s", (_, options, names) => {
		main(`const NAME = "B";
const required = ["A", NAME] as const;
const envFileConfig = { required };
const options: BootstrapOptions = { port: 1, envFileConfig };
// bootstrap(App, { envFileConfig: { required: ["OLD"] } });
void bootstrap(App, ${options});`);
		expect(findRequiredVariables()).toEqual({ names, unread: [] });
	});

	it.each([
		["config.values", "envFileConfig of bootstrap() in src/main.ts"],
		["{ ...common }", "envFileConfig of bootstrap() in src/main.ts"],
		["{ envFileConfig: { required: names() } }", "envFileConfig of bootstrap() in src/main.ts"],
		["{ envFileConfig: { required: [...names] } }", "...names in src/main.ts"],
		['{ envFileConfig: { required: ["A B"] } }', '"A B" in src/main.ts'],
	])("v4: says what it cannot read: %s", (options, unread) => {
		main(`void bootstrap(App, ${options});`);
		expect(findRequiredVariables()).toEqual({ names: [], unread: [unread] });
	});

	it("takes no other function of the name", () => {
		main("class Cache { async bootstrap() {} }\nthis.bootstrap(App, make());");
		put("src/own.ts", "const defineEnv = (a) => a; defineEnv(make());");
		expect(findRequiredVariables()).toEqual({ names: [], unread: [] });
	});
});

describe("the Compose file", () => {
	const compose = async (environment = "production", analyze = true): Promise<string> => {
		output = "";
		await containerizeProject({
			target: "compose",
			environment,
			preset: "standard",
			analyze,
			skipCompose: false,
			includeCi: false,
			force: true,
		});
		return fs.readFileSync(
			environment === "production"
				? "docker-compose.yml"
				: `docker-compose.${environment}.yml`,
			"utf8",
		);
	};
	const variables = (file: string) =>
		/^ {4}environment:\n((?: {6}.+\n)+)/m
			.exec(file)![1]
			.trimEnd()
			.split("\n")
			.map((line) => line.trim());

	it("does not start without the variables of defineEnv()", async () => {
		env(`defineEnv(z.object({
	PORT: z.coerce.number(),
	API_KEY: z.string(),
	SALT: z.string().default("a-secret-default"),
}));`);
		put(".env", "API_KEY=the-value-of-the-key\n");
		const file = await compose();

		expect(variables(file)).toEqual([
			"NODE_ENV: production",
			"PORT: 3000",
			"API_KEY: ${API_KEY:?set API_KEY}",
		]);
		expect(file).not.toMatch(/a-secret-default|the-value-of-the-key|SALT/);
		expect(output).toContain("Required variables: API_KEY.");
		expect(output).not.toContain("the-value-of-the-key");

		expect(variables(await compose("production", false))).toEqual(variables(file));
		expect(await compose("staging")).toContain("API_KEY: ${API_KEY:?set API_KEY}");
		// `down` and `logs` have to work without it there.
		expect(await compose("development")).toContain("API_KEY: ${API_KEY:-}");
	});

	it("leaves a variable to the env file that has it", async () => {
		main(`void bootstrap(App, { envFileConfig: {
	files: { production: ".env.prod" },
	required: ["IN_FILE", "IN_BASE", "EMPTY", "QUOTED", "NOWHERE"],
} });`);
		put(".env.prod", 'export IN_FILE=1\nEMPTY=\nQUOTED=""\n#NOWHERE=1\n');
		put(".env", "IN_BASE=1\n");
		const file = await compose();

		expect(file).toContain("    env_file:\n      - .env.prod\n      - .env\n");
		expect(variables(file).slice(2)).toEqual([
			"EMPTY: ${EMPTY:?set EMPTY}",
			"QUOTED: ${QUOTED:?set QUOTED}",
			"NOWHERE: ${NOWHERE:?set NOWHERE}",
		]);
	});

	it("asks for DATABASE_URL unless it runs the database", async () => {
		main('void bootstrap(App, { envFileConfig: { skipFileLoading: true, required: ["DATABASE_URL"] } });');
		expect(await compose()).toContain("DATABASE_URL: ${DATABASE_URL:?set DATABASE_URL}");

		fs.writeFileSync("package.json", '{ "dependencies": { "pg": "8" } }');
		expect(variables(await compose())).toContain(
			"DATABASE_URL: postgresql://postgres:${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}@db:5432/expressots",
		);
		expect(output).not.toContain("Required variables");
	});

	it("says what it could not read, and writes the file", async () => {
		env("defineEnv(makeSchema());");
		expect(variables(await compose())).toEqual(["NODE_ENV: production", "PORT: 3000"]);
		expect(output).toContain("the schema of defineEnv() in src/env.ts");
		expect(output).toContain('under "environment" in docker-compose.yml');
	});
});
