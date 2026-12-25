/**
 * The address v4 and v5 see of a client behind one proxy, over HTTP: the
 * application on v4, on both, and on v5. The client has put an entry of its
 * own at the left of `X-Forwarded-For`, which none of them may believe.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { appWith, removeProjects } from "./project";
import { answers, build, cli, committed, git } from "./running";

jest.setTimeout(120_000);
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
	edit(root, "src/stays.ts", (text) =>
		text
			.replace(/who\(@request.*/, 'who() { return { ip: "" }; }')
			.replace(", request }", " }"),
	);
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
