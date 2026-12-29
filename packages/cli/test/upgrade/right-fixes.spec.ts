/**
 * What `upgrade` says of the limit for bodies that gets larger, and of a
 * RegExp as CORS origin: the texts word for word, and that both are true of
 * the application that runs.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_570_000);
afterAll(removeProjects);

const HOME = `import { controller, Get, Post } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

@controller("/home")
export class Home {
    @Get("/") home() { return { a: 1 }; }
    @Post("/") make() { return { a: 2 }; }
}
export const HomeModule = CreateModule([Home]);
`;

/** An application that calls these, and no parser unless they do. */
const v4 = (configure: string, before = "", parse = "") => ({
	"src/home.ts": HOME,
	"src/app.ts": appWith("[HomeModule]", {
		configure,
		before: `import { HomeModule } from "./home";\n${before}`,
	}).replace("this.Middleware.parse();", parse),
});

const find = (
	rule: string,
	files: Record<string, string>,
	without: Array<string> = [],
) =>
	run(project(files), { without })
		.findings.filter((one) => one.rule === rule)
		.map(({ level, message, fix }) => ({ level, message, fix }));

describe("the one limit for bodies", () => {
	const limits = (configure: string) =>
		find("body-parsing", v4(configure)).filter(({ message }) =>
			message.includes("one limit"),
		);

	it.each([
		[
			"JSON is smaller",
			`this.Middleware.parse({ json: { limit: "10kb" } });`,
			"v4 read JSON up to 10 KiB and forms up to 100 KiB. v5 has one limit, maxBodySize: 100 KiB.",
		],
		[
			"forms are smaller",
			`this.Middleware.parse({ json: { limit: "2mb" }, urlencoded: { limit: 1500, extended: true } });`,
			"v4 read JSON up to 2 MiB and forms up to 1500 bytes. v5 has one limit, maxBodySize: 2 MiB.",
		],
		[
			"two calls, one for each",
			`this.Middleware.parse({ json: { limit: "10kb" }, urlencoded: false });
        this.Middleware.parse({ json: { limit: "5mb" }, urlencoded: { limit: "1mb" } });`,
			"v4 read JSON up to 10 KiB and forms up to 1 MiB. v5 has one limit, maxBodySize: 1 MiB.",
		],
	])("is said once where %s", (_, configure, message) => {
		expect(limits(configure)).toEqual([
			{
				level: "changed",
				message,
				fix: "Lower it in createApp(), or set maxBodySize on single routes.",
			},
		]);
	});

	it.each([
		["both have the default", "this.Middleware.parse();"],
		[
			"both have the same",
			`this.Middleware.parse({ json: { limit: "1mb" }, urlencoded: { limit: 1048576 } });`,
		],
		[
			"only JSON is read",
			`this.Middleware.parse({ json: { limit: "10kb" }, urlencoded: false });`,
		],
		[
			"only forms are read",
			`this.Middleware.parse({ json: false, urlencoded: { limit: "10kb" } });`,
		],
		["nothing is read", ""],
	])("is not said where %s", (_, configure) => {
		expect(limits(configure)).toEqual([]);
	});

	it("is the one that answers 413", async () => {
		const KIB = 1024;
		const root = committed(
			v4(
				`this.Middleware.parse({ json: { limit: "10kb" }, urlencoded: { limit: "150kb" } });`,
			),
		);
		const json = (length: number) => ({
			method: "POST",
			path: "/api/home",
			headers: { "content-type": "application/json" },
			body: `["${"a".repeat(length - 4)}"]`,
		});
		const requests = [
			json(10 * KIB),
			json(10 * KIB + 1),
			json(150 * KIB),
			json(150 * KIB + 1),
		];
		const statuses = async () => {
			expect(build(root)).toEqual([]);
			return (await answers(root, requests)).map(({ status }) => status);
		};
		const [accepted, ...refused] = await statuses();
		expect(accepted).toBeLessThan(300);
		expect(refused).toEqual([413, 413, 413]);

		const { json: report } = cli(root, "--write");
		expect(report.findings.map(({ message }) => message)).toContain(
			"v4 read JSON up to 10 KiB and forms up to 150 KiB. v5 has one limit, maxBodySize: 150 KiB.",
		);
		expect(await statuses()).toEqual([accepted, accepted, accepted, 413]);
	});
});

describe("a RegExp as CORS origin", () => {
	const cors = (origin: string) =>
		`this.Middleware.security({ headers: false, cors: { origin: ${origin}, credentials: true } });`;
	const refusal = (shown: string, instead: string) => ({
		level: "blocked",
		message: `CORS is given a RegExp as origin, \`${shown}\`, and cors() of v5 takes none.`,
		fix: `Write a function in its place: it gets the origin and returns true for one it allows. To do so, run upgrade again with --without cors, then add cors({ origin: ${instead}, credentials: true }) of @expressots/micro/middleware to the middleware of createApp().`,
	});

	it.each([
		[
			"alone",
			"/good\\.example$/",
			"",
			"/good\\.example$/",
			"(origin) => /good\\.example$/.test(origin)",
		],
		[
			"in a list",
			`["https://a.example", /good\\.example$/]`,
			"",
			"/good\\.example$/",
			`(origin) => origin === "https://a.example" || /good\\.example$/.test(origin)`,
		],
		[
			"in a constant",
			"GOOD",
			"const GOOD = /good\\.example$/;",
			"/good\\.example$/",
			"(origin) => /good\\.example$/.test(origin)",
		],
		[
			"in a list that is a constant",
			"GOOD",
			`const GOOD = ["https://a.example", /good\\.example$/];`,
			"/good\\.example$/",
			`(origin) => origin === "https://a.example" || /good\\.example$/.test(origin)`,
		],
		[
			"in a list that only runs",
			"GOOD",
			`const GOOD: Array<string | RegExp> = "a.example,b.example".split(",").map((one) => new RegExp(one));`,
			"GOOD",
			`(origin) => [GOOD].flat().some((one) => typeof one === "string" ? one === origin : one.test(origin))`,
		],
	])(
		"%s is refused, with its function",
		(_, origin, before, shown, instead) => {
			const files = v4(cors(origin), before);
			expect(
				run(project(files)).findings.filter(
					({ level }) => level === "blocked",
				),
			).toEqual([expect.objectContaining(refusal(shown, instead))]);
			expect(
				find("express-middleware", files, ["cors"]).filter(
					({ level }) => level === "blocked",
				),
			).toEqual([]);
		},
	);

	it.each([
		["a string", `"https://a.example"`],
		["a list of strings", `["https://a.example", "https://b.example"]`],
	])("%s is taken over as before", (_, origin) => {
		expect(
			run(project(v4(cors(origin)))).findings.filter(
				({ level }) => level === "blocked",
			),
		).toEqual([]);
	});

	it("works as printed", async () => {
		const root = committed(
			v4(cors(`["https://a.example", /\\.good\\.example$/]`)),
		);
		const { json: refused } = cli(root);
		const { fix } = refused.findings.find(
			({ rule }) => rule === "express-middleware",
		)!;
		const printed = /add (cors\(\{.*\}\)) of (\S+) to/.exec(fix)!;

		cli(root, "--write", "--without", "cors");
		const file = ["src/main.ts", "src/app.ts"]
			.map((name) => path.join(root, name))
			.find(
				(name) =>
					fs.existsSync(name) &&
					fs.readFileSync(name, "utf8").includes("createApp("),
			)!;
		const text = fs.readFileSync(file, "utf8");
		const written = /middleware: \[/.test(text)
			? text.replace("middleware: [", `middleware: [${printed[1]}, `)
			: text.replace(
					/createApp\((\[[^\]]*\]), \{/,
					`createApp($1, { middleware: [${printed[1]}],`,
				);
		expect(written).toContain(printed[1]);
		fs.writeFileSync(
			file,
			`import { cors } from "${printed[2]}";\n${written}`,
		);
		expect(build(root)).toEqual([]);

		const from = (origin: string) => ({
			path: "/api/home",
			headers: { origin },
		});
		const allowed = (
			await answers(root, [
				from("https://a.example"),
				from("https://b.good.example"),
				from("https://evil.example"),
			])
		).map(({ headers }) => headers["access-control-allow-origin"]);
		expect(allowed).toEqual([
			"https://a.example",
			"https://b.good.example",
			undefined,
		]);
	});
});
