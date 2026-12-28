/**
 * The presets of `upgrade` beside those of `@expressots/compat`, so that a
 * moved application allows the same websites, and no table can fall behind.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { MIDDLEWARE_PRESETS, SECURITY_PRESETS } from "../../src/upgrade/names";
import { upgrade } from "../../src/upgrade/upgrade";
import { appWith, project, removeProjects } from "./project";
import { answers, build, cli, committed } from "./running";

jest.setTimeout(120_000);
afterAll(removeProjects);

type Security = {
	headers?: unknown;
	cors?: { origin?: unknown };
	rateLimit?: { windowMs: number; max: number } | false;
};
type Preset = { security?: string | Security };

// As built: compat's sources need the settings of its own tests.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Middleware } = require("../../../compat") as {
	Middleware: new () => {
		getAllPresets(): Record<string, Preset>;
		applyPreset(name: string, overrides?: object): void;
		security(config?: unknown): void;
		parse(): void;
		getSecurityPreset(name: string): Security;
	};
};
const compat = new Middleware();
const presets = compat.getAllPresets();
const securityOf = (security: string | Security): Security =>
	typeof security === "string"
		? compat.getSecurityPreset(security)
		: security;

/** What compat gives to `security()` for a preset with overrides. */
function merged(name: string, overrides: object): unknown {
	const middleware = new Middleware();
	jest.spyOn(middleware, "parse").mockImplementation();
	const spy = jest.spyOn(middleware, "security").mockImplementation();
	middleware.applyPreset(name, overrides);
	return spy.mock.calls[0][0];
}

const HOME = `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
@controller("/home")
export class Home { @Get("/") a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`;
const files = (configure: string): Record<string, string> => ({
	"src/home.ts": HOME,
	"src/app.ts": appWith("[HomeModule]", {
		before: 'import { HomeModule } from "./home";',
		configure,
	}),
});

/** The `cors(...)` that upgrade writes, and what it says. */
function moved(configure: string): { cors?: string; said: string } {
	const { json, plan } = upgrade({
		cwd: project(files(configure)),
		modules: [],
		without: ["rate-limit"],
	});
	expect(json.findings.filter(({ level }) => level === "blocked")).toEqual(
		[],
	);
	const app = plan?.files.find(({ path }) => path === "src/app.ts")?.after;
	expect(app).toContain("createApp(");
	return {
		cors: /\bcors\(\{.*?\}\)/.exec(app!)?.[0],
		said: json.findings.map(({ message }) => message).join("\n"),
	};
}
const NONE = "No other website can read the answers";
const NAMED = 'cors({ origin: "https://app.example.com" })';

it("has the values of compat", () => {
	expect(MIDDLEWARE_PRESETS).toEqual(presets);
	for (const [name, security] of Object.entries(SECURITY_PRESETS)) {
		const { cors, ...rest } = compat.getSecurityPreset(name);
		// Both turn the cors package off, and compat then drops credentials.
		expect(security).toEqual(cors ? { ...rest, cors } : rest);
	}
});

describe("allows the websites that compat allows", () => {
	it.each([
		...Object.entries(presets).map(([name, { security }]) => [
			`applyPreset("${name}")`,
			security && securityOf(security),
		]),
		...Object.keys(SECURITY_PRESETS).map((name) => [
			`security("${name}")`,
			securityOf(name),
		]),
		["security()", securityOf("standard")],
	] as Array<[string, Security | undefined]>)("%s", (call, security) => {
		const { cors, said } = moved(`this.Middleware.${call};`);
		if (security?.cors?.origin === true)
			expect(cors).toMatch(/^cors\(\{ origin: "\*"/);
		else expect(cors).toBeUndefined();
		const isUnnamed = security && security.cors?.origin === undefined;
		expect(said.includes(NONE)).toBe(isUnnamed === true);
		expect(said.includes(NAMED)).toBe(isUnnamed === true);
	});

	it.each([
		["{}"],
		['{ headers: "helmet" }'],
		["{ cors: {} }"],
		['{ cors: { methods: ["GET"] } }'],
		['{ cors: { origin: "" } }'],
		["{ cors: { origin: null as any } }"],
	])("security(%s): none, and says so", (options) => {
		const { cors, said } = moved(`this.Middleware.security(${options});`);
		expect(cors).toBeUndefined();
		expect(said).toContain(NONE);
		expect(said).toContain(NAMED);
	});

	it.each([["false"], ["{ origin: false }"], ["{ origin: [] }"]])(
		"cors: %s: none, as it is written",
		(options) => {
			const { cors, said } = moved(
				`this.Middleware.security({ cors: ${options} });`,
			);
			expect(cors).toBeUndefined();
			expect(said).not.toContain(NONE);
		},
	);

	it.each([
		["true", 'cors({ origin: "*" })'],
		['{ origin: "*" }', 'cors({ origin: "*" })'],
		["{ origin: true }", 'cors({ origin: "*" })'],
		[
			'{ origin: ["https://a.example"] }',
			'cors({ origin: ["https://a.example"] })',
		],
		[
			'{ origin: (origin: any) => origin === "https://a.example" }',
			undefined,
		],
	])("cors: %s: what the application writes", (options, expected) => {
		if (expected)
			return expect(
				moved(`this.Middleware.security({ cors: ${options} });`).cors,
			).toBe(expected);
		// What a function answers differs: `upgrade` writes it as it is.
		const { cors } = moved(
			`this.Middleware.security({ cors: ${options} });`,
		);
		expect(cors).toContain('origin === "https://a.example"');
	});
});

it("merges the overrides of a preset as compat does", () => {
	const cors = { origin: ["https://a.example"] };
	expect(merged("api", { security: { cors } })).toEqual({
		...SECURITY_PRESETS.api,
		cors,
	});
	const configure =
		'this.Middleware.applyPreset("api", { security: { cors: { origin: ["https://a.example"] } } });';
	const { json } = upgrade({
		cwd: project(files(configure)),
		modules: [],
		without: [],
	});
	// The preset's helmet and rate limit stay beside it.
	expect(
		json.findings.find(({ level }) => level === "blocked")?.message,
	).toContain("rate limit (100 a minute)");
	expect(moved(configure).cors).toBe(
		'cors({ origin: ["https://a.example"] })',
	);
	expect(moved(configure).said).toContain("secureHeaders()");
});

it("answers another website alike before and after the move, over HTTP", async () => {
	const root = committed(files('this.Middleware.applyPreset("api");'));
	// The packages themselves, and not what stands for them in other tests.
	const compatModules = path.resolve(
		__dirname,
		"../../../compat/node_modules",
	);
	for (const name of ["cors", "express-rate-limit"]) {
		const at = path.join(root, "node_modules", name);
		fs.rmSync(at, { recursive: true });
		fs.symlinkSync(
			fs.realpathSync(path.join(compatModules, name)),
			at,
			"junction",
		);
	}
	const website = { origin: "https://other.example" };
	const requests = [
		{ path: "/api/home", headers: website },
		{
			path: "/api/home",
			method: "OPTIONS",
			headers: { ...website, "access-control-request-method": "POST" },
		},
		{ path: "/api/home" },
	];
	const allowed = async (): Promise<Array<string | undefined>> => {
		expect(build(root)).toEqual([]);
		const found = await answers(root, requests);
		expect(found[0]).toMatchObject({ status: 200, body: { a: 1 } });
		expect(found[2]).toMatchObject({ status: 200, body: { a: 1 } });
		return found.map(
			({ headers }) => headers["access-control-allow-origin"],
		);
	};
	const before = await allowed();
	expect(cli(root, "--write", "--without", "rate-limit").status).toBe(0);
	const app = fs.readFileSync(path.join(root, "src/app.ts"), "utf8");
	expect(app).toContain("createApp(");
	expect(await allowed()).toEqual(before);
	expect(before).toEqual([undefined, undefined, undefined]);

	// Named as the report says, that website is let in.
	fs.writeFileSync(
		path.join(root, "src/app.ts"),
		app
			.replace("secureHeaders()", `secureHeaders(), ${NAMED}`)
			.replace("{ secureHeaders }", "{ cors, secureHeaders }")
			.replaceAll("https://app.example.com", website.origin),
	);
	expect((await allowed())[0]).toBe(website.origin);
});
