/**
 * The address v4 and v5 see of a client behind one proxy, over HTTP: the
 * application on v4, on both, and on v5. The client has put an entry of its
 * own at the left of `X-Forwarded-For`, which none of them may believe.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { appWith, removeProjects } from "./project";
import { answers, build, cli, committed, git } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_570_000);
afterAll(removeProjects);

const CLIENT = "203.0.113.7";
const HEADERS = { "x-forwarded-for": `6.6.6.6, ${CLIENT}` };

const HEAD = `import { controller, Get, request } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
`;
/** Two modules that answer with the address, of which v5 cannot take the request. */
const V4 = {
	"src/moves.ts": `${HEAD.replace(", request", "")}
@controller("/moves")
export class Moves {
    @Get("/") who() { return { ip: "" }; }
}
export const MovesModule = CreateModule([Moves]);
`,
	"src/stays.ts": `${HEAD}
@controller("/stays")
export class Stays {
    @Get("/") who(@request() req: { ip?: string; app: unknown }) { return { ip: req.app ? req.ip : "" }; }
}
export const StaysModule = CreateModule([Stays]);
`,
	"src/app.ts": appWith("[MovesModule, StaysModule]", {
		before: `import { MovesModule } from "./moves";
import { StaysModule } from "./stays";`,
		configure: "this.setTrustProxy(1);",
	}),
};

/** What a route says of the client, from the application as built. */
async function seen(root: string, ...paths: Array<string>) {
	expect(build(root)).toEqual([]);
	return (
		await answers(
			root,
			paths.map((at) => ({ path: at, headers: HEADERS })),
		)
	).map(({ body }) => body);
}

/** Change a file as its user does. */
function edit(root: string, name: string, change: (text: string) => string) {
	const file = path.join(root, name);
	const before = fs.readFileSync(file, "utf8");
	const after = change(before);
	expect(after).not.toBe(before);
	fs.writeFileSync(file, after);
}

/** A route on v5 that upgrade wrote, answering with the address. */
const withAddress = (text: string): string =>
	`import { clientAddress } from "@expressots/micro/node";\n${text.replace(
		/who\(\) \{ return \{ ip: "" \}; \}/,
		"who({ request }: { request: Request }) { return { ip: clientAddress(request) }; }",
	)}`;

it("is the same on v4, on both and on v5", async () => {
	const root = committed(V4);
	expect(await seen(root, "/api/stays")).toEqual([{ ip: CLIENT }]);

	const first = cli(root, "--write");
	expect(first.json.modules.map(({ status }) => status)).toEqual([
		"written",
		"blocked",
	]);
	edit(root, "src/moves.ts", withAddress);
	expect(await seen(root, "/api/moves", "/api/stays")).toEqual([
		{ ip: CLIENT },
		{ ip: CLIENT },
	]);

	// What the finding asks for: the handler no longer takes Express's request.
	edit(root, "src/stays.ts", noRequest);
	git(root, "add", "-A");
	git(root, "commit", "-qm", "both");
	const last = cli(root, "--write");
	expect(last.json.findings.filter((it) => it.level === "blocked")).toEqual(
		[],
	);
	expect(fs.readFileSync(path.join(root, "src/main.ts"), "utf8")).toContain(
		"void serve(app, { port: Number(process.env.PORT ?? 3000), trustProxy: 1 });",
	);
	expect(fs.readFileSync(path.join(root, "src/app.ts"), "utf8")).not.toMatch(
		/AppExpress|setTrustProxy/,
	);
	edit(root, "src/stays.ts", withAddress);
	expect(await seen(root, "/api/moves", "/api/stays")).toEqual([
		{ ip: CLIENT },
		{ ip: CLIENT },
	]);
});

/** Ways to run it, and whom v4 takes for the client. With two proxies there, 6.6.6.6 is the client's. */
const RUNS: Array<[Record<string, string>, string]> = [
	[{}, CLIENT],
	[{ DIRECT: "1" }, "127.0.0.1"],
	[{ CDN: "1" }, "6.6.6.6"],
	[{ DIRECT: "1", CDN: "1" }, "6.6.6.6"],
];

/** Who the client is in each of `RUNS`, from the application as built. */
async function seenInRuns(root: string): Promise<Array<unknown>> {
	expect(build(root)).toEqual([]);
	const all: Array<unknown> = [];
	for (const [env] of RUNS) {
		Object.assign(process.env, env);
		try {
			const [{ body }] = await answers(root, [
				{ path: "/api/stays", headers: HEADERS },
			]);
			all.push((body as { ip: string }).ip.replace("::ffff:", ""));
		} finally {
			for (const name of Object.keys(env)) delete process.env[name];
		}
	}
	return all;
}

/** The one module of the tests below, once v5 can take it. */
const noRequest = (text: string): string =>
	text
		.replace(/who\(@request.*/, 'who() { return { ip: "" }; }')
		.replace(", request }", " }");

/** What the finding asks for: a fixed value in the call, and once upgraded the expression by hand. */
function follow(root: string, calls: string, value: string): void {
	const [step, ...others] = cli(root, "--write").json.findings.filter(
		({ rule }) => rule === "trust-proxy",
	);
	expect(others).toEqual([]);
	expect(step).toMatchObject({ level: "blocked", file: "src/app.ts" });
	expect(step.fix).toContain(
		"the plain statement this.setTrustProxy(<value>)",
	);
	expect(step.fix).toContain("into trustProxy of serve() by hand");

	edit(root, "src/app.ts", (text) =>
		text.replace(calls, "this.setTrustProxy(false);"),
	);
	git(root, "commit", "-qam", "one statement");
	expect(
		cli(root, "--write").json.findings.filter(
			({ level }) => level === "blocked",
		),
	).toEqual([]);
	edit(root, "src/main.ts", (text) =>
		text.replace("trustProxy: false", `trustProxy: ${value}`),
	);
}

it.each([
	["1", CLIENT],
	["0", "127.0.0.1"],
])("reads by hand a variable that only .env has: HOPS=%s", async (hops, ip) => {
	expect(process.env.HOPS).toBeUndefined();
	const value = "Number(process.env.HOPS ?? 3)";
	const root = committed({
		"src/stays.ts": V4["src/stays.ts"],
		"src/app.ts": appWith("[StaysModule]", {
			before: `import { StaysModule } from "./stays";`,
			configure: `this.setTrustProxy(${value});`,
		}),
	});
	for (const name of [".env", ".env.production"])
		fs.writeFileSync(path.join(root, name), `HOPS=${hops}\n`);
	fs.appendFileSync(
		path.join(root, ".git/info/exclude"),
		".env.production\n",
	);
	const address = async (): Promise<string> => {
		const [body] = (await seen(root, "/api/stays")) as [{ ip: string }];
		return body.ip.replace("::ffff:", "");
	};
	expect(await address()).toBe(ip);

	edit(root, "src/stays.ts", noRequest);
	git(root, "commit", "-qam", "no request");
	follow(root, `this.setTrustProxy(${value});`, value);
	edit(root, "src/stays.ts", withAddress);
	expect(await address()).toBe(ip);
});

it.each([
	[
		"ifs that change an earlier call",
		`this.setTrustProxy(1);
        if (process.env.DIRECT) this.setTrustProxy(false);
        if (process.env.CDN) this.setTrustProxy(2);`,
		"process.env.CDN ? 2 : process.env.DIRECT ? false : 1",
		RUNS.map(([, ip]) => ip),
	],
	[
		"a return before the call",
		`if (process.env.DIRECT) return;
        this.setTrustProxy(1);`,
		"process.env.DIRECT ? false : 1",
		[CLIENT, "127.0.0.1", CLIENT, "127.0.0.1"],
	],
])(
	"is the same on v5 once the step is followed: %s",
	async (_name, calls, value, expected) => {
		const root = committed({
			"src/stays.ts": V4["src/stays.ts"],
			"src/app.ts": appWith("[StaysModule]", {
				before: `import { StaysModule } from "./stays";`,
				configure: calls,
			}),
		});
		expect(await seenInRuns(root)).toEqual(expected);

		// v5 has no request of Express: a finding of its own.
		edit(root, "src/stays.ts", noRequest);
		git(root, "commit", "-qam", "no request");
		follow(root, calls, value);
		edit(root, "src/stays.ts", withAddress);
		expect(await seenInRuns(root)).toEqual(expected);
	},
);
