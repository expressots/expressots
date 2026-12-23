/**
 * Middleware that can end a request without passing it on, by an error in what
 * it calls, by the answer it sends, or in code upgrade cannot read. No route
 * behind it is written `public`.
 */

import { answersItself } from "../../src/upgrade/answers-itself";
import { Project } from "../../src/upgrade/project";
import { appWith, project, removeProjects, run } from "./project";

jest.setTimeout(120_000);
afterAll(removeProjects);

const HELPERS = `import plain, { verify } from "plain";
import express from "express";
type Req = any; type Res = any; type Next = any;
export class AppError extends Error { constructor(message: string, readonly status: number) { super(message); } }
export function check(req: Req): any { if (!req.headers["x-t"]) throw new AppError("No such page", 404); }
export const deep = (req: Req): any => deeper(req);
const deeper = (req: Req): any => { deepest(req); };
const deepest = (req: Req): any => { check(req); };
export const alias = check;
export function over(one: string): any;
export function over(one: number): any;
export function over(one: any): any { check(one); }
export const mark = (req: Req): any => { req.seen = true; };
export const safe = (req: Req): any => { try { check(req); } catch { req.no = true; } };
export const again = (req: Req): any => { try { mark(req); } catch (error) { throw error; } };
export const quiet = async (req: Req): Promise<any> => check(req);
export const rejects = (req: Req): any => Promise.reject(new Error());
export const makes = (req: Req): any => new Promise((ok: any, no: any) => (req.a ? ok() : no(new Error())));
export const loops = (n: number): any => n && loops(n - 1);
export const each = (all: any[], run: (one: any) => void): void => { for (const one of all) run(one); };
export const refuse = (res: Res): any => res.status(404).json({});
export const refuses = (answer: Res): any => { refuse(answer); };
export const stamp = (res: Res): any => { res.setHeader("x", "1"); res.set("y", "2"); };
export const typed = (res: { status(n: number): any; setHeader(name: string, value: string): void }): any => { res.setHeader("x", "1"); res.status(200); };
export const context = ({ res }: any): any => res.end();
export class Service {
	async load(id: string): Promise<any> { if (!id) throw new Error("no"); return id; }
	async find(id: string): Promise<any> { return id; }
	get user(): any { throw new Error(); }
	set gate(one: any) { check(one); }
}
export class Strict { value = check({}); }
export class Reply { constructor(private readonly out: Res) {} no(): void { this.out.end(); } }
export const must = (one: any): any => { check(one); };
export class Loose { value = 1; }
export interface Store { read(id: string): any; }
export class FileStore implements Store { read(id: string): any { throw new Error(id); } }
export interface Log { write(line: string): void; }
export class LineLog implements Log { write(line: string): void { console.log(line); } }
export interface Unknown { ask(id: string): any; }
export abstract class Base { run(req: Req): any { return this.step(req); } abstract step(req: Req): any; }
export class Step extends Base { step(req: Req): any { check(req); } }
export declare const service: Service, store: Store, log: Log, unknown: Unknown, base: Base;
export const closed = plain.Router();
closed.use("/a", (req: Req, res: Res, next: Next) => { check(req); next(); });
export const chained = plain.Router();
chained.route("/a").get((req: Req, res: Res) => res.json({}));
export const open = express.Router();
open.use(express.json(), (req: Req, res: Res, next: Next) => next());
export const debug = plain("app");
export const table: any = { check };
export const handlers = [(req: Req, res: Res, next: Next) => next()];
void verify;
`;

/** The body of (req, res, next), and whether it can end the request there. */
const BODIES: Array<[string, boolean]> = [
	// An error of the project's code that nothing catches.
	["check(req); next();", true],
	["req.t = check(req); next();", true],
	["const t = check(req); next();", true],
	["if (check(req)) req.a = 1; next();", true],
	["for (const one of check(req)) req.a = one; next();", true],
	["switch (check(req)) { default: next(); }", true],
	["deep(req); next();", true],
	["alias(req); next();", true],
	["over(1); next();", true],
	["again(req); next();", true],
	["await quiet(req); next();", true],
	["rejects(req); next();", true],
	["makes(req); next();", true],
	["Promise.reject(new Error()); next();", true],
	["req.t = await service.load(req.id); next();", true],
	["req.t = service.user; next();", true],
	["new Strict(); next();", true],
	["store.read(req.id); next();", true],
	["base.run(req); next();", true],
	["unknown.ask(req.id); next();", true],
	["table.check(req); next();", true],
	["verify(req.token); next();", true],
	["req.all.forEach(check); next();", true],
	["each(req.all, (one) => check(one)); next();", true],
	["(() => check(req))(); next();", true],
	["check.call(null, req); next();", true],
	["try { check(req); } finally { req.a = 1; } next();", true],
	["try { check(req); } catch { return; } next();", true],
	["quiet(req).then(() => next()).catch(next);", true],
	["quiet(req).then(() => next(), next);", true],
	["quiet(req).then(() => next()).catch((error) => next(error));", true],
	["quiet(req).then(() => next()).catch(() => undefined);", true],
	["setTimeout(next, 1); check(req);", true],
	["handlers.forEach((one) => one(req)); next();", true],
	["must`x`; next();", true],
	["service.gate = req; next();", true],
	// An answer, whether or not next() is called as well.
	['if (!req.headers["x-t"]) res.status(404).json({}); next();', true],
	["next(); res.end();", true],
	["if (req.a) next(); else { res.sendStatus(404); next(); }", true],
	["const out = res; out.end(); next();", true],
	['res["end"](); next();', true],
	["req.res.end(); next();", true],
	["refuse(res); next();", true],
	["refuses(res); next();", true],
	["context({ req, res }); next();", true],
	["const no = () => res.end(); if (req.a) no(); next();", true],
	["setTimeout(() => res.status(503).end(), 9); next();", true],
	["quiet(req).catch(() => res.end()); next();", true],
	["req.destroy(); next();", true],
	["new Reply(res).no(); next();", true],
	["(async () => { await quiet(req); next(); })();", true],
	["req.file.pipe(res); next();", true],
	["try { check(req); } catch { res.sendStatus(404); } next();", true],
	// These pass every request on.
	['res.setHeader("x", "1"); res.set("y", "2"); next();', false],
	["stamp(res); typed(res); next();", false],
	["res.status(200); next();", false],
	['console.log(req.url); debug("x"); log.write(req.url); next();', false],
	['const at = 1; res.on("finish", () => { mark(at); }); next();', false],
	['res.once("close", () => check(req)); next();', false],
	["try { check(req); } catch { req.a = 1; } next();", false],
	["try { check(req); next(); } catch { next(); }", false],
	[
		"try { if (req.a) throw new Error(); } catch { req.a = 1; } next();",
		false,
	],
	["try { check(req); } finally { next(); }", false],
	["try { req.t = await service.load(1); } catch { } next();", false],
	["safe(req); mark(req); next();", false],
	["quiet(req).catch(() => undefined); next();", false],
	["quiet(req).then(() => next()).catch(() => next());", false],
	["req.t = await service.find(req.id); next();", false],
	["loops(3); next();", false],
	["(async () => { mark(req); next(); })();", false],
	["new Loose(); next();", false],
	["each(req.all, (one) => mark(one)); next();", false],
	[
		"const end = res.end; res.end = (...all) => { end.apply(res, all); }; next();",
		false,
	],
	["next(); check(req);", false],
	["plain(req, res); next();", false],
];

/** What is given to add(), and whether that can end a request. */
const GIVEN: Array<[string, boolean]> = [
	["handlers[0]", true],
	["handlers[0]()", true],
	["table.check", true],
	["(undefined as any).mw", true],
	["req.a || handlers[0]", true],
	["refuse.bind(null)", true],
	['require("./gate")', true],
	[
		"(req: any, res: { setHeader(a: string, b: string): void; tell(): void }, next: () => void) => { res.setHeader('x', '1'); res.tell(); next(); }",
		false,
	],
	[
		"(req: any, res: { end(): void }, next: () => void) => { res.end(); next(); }",
		true,
	],
	["closed", true],
	["chained", true],
	["open", false],
	["[...handlers]", false],
	["handlers", false],
	["req.a && handlers", false],
	["req.a ? handlers : undefined", false],
	// What a package gives is not read, and counts where nobody knows it.
	["plain", true],
	["plain.tools.one", true],
	["plain.tools.one()", true],
	["debug", true],
	['require("plain")', true],
	["express.static('public')", false],
	['require("compression")()', false],
	['require("@scope/plain/one")', true],
];

it("reads whether middleware can end a request", () => {
	const names = [
		...HELPERS.matchAll(
			/^export (?:abstract )?(?:const|class|function) (\w+)/gm,
		),
	].map(([, name]) => name);
	const root = project({
		"src/app.ts": appWith("[]"),
		"src/packages.d.ts":
			'declare module "plain" { const plain: any; export default plain; export function verify(one: any): any; }\ndeclare module "express" { const express: any; export default express; }\n',
		"src/helpers.ts": HELPERS,
		"src/all.ts": `import plain, { verify } from "plain";
import express from "express";
import { ${[...new Set(names)].join(", ")}, service, store, log, unknown, base } from "./helpers";
declare const req: any;
export const all = [
${BODIES.map(([code]) => `	async (req: any, res: any, next: any) => { ${code} },`).join("\n")}
${GIVEN.map(([code]) => `	${code},`).join("\n")}
];
`,
	});
	const p = Project.open(root);
	const file = p.files.find((one) => p.path(one) === "src/all.ts")!;
	const found: Array<boolean> = [];
	p.walk(file, (node) => {
		if (
			p.ts.isVariableDeclaration(node) &&
			node.name.getText() === "all" &&
			node.initializer &&
			p.ts.isArrayLiteralExpression(node.initializer)
		)
			// A spread has its value read, as in a list.
			found.push(
				...node.initializer.elements.map((one) =>
					answersItself(p, one),
				),
			);
		return true;
	});
	const expected = [...BODIES, ...GIVEN];
	expect(expected.map(([code], n) => [code, found[n]])).toEqual(expected);
});

const added = (declared: string): Record<string, string> => ({
	"src/packages.d.ts":
		'declare module "express" { export type Request = any; export type Response = any; export type NextFunction = () => void; }\n',
	"src/service.ts":
		'export class Service { async load(id: string) { if (!id) throw new Error("no"); return id; } }\n',
	"src/home.ts": `import { controller, Get } from "@expressots/adapter-express";
@controller("/home")
export class Home { @Get("/") home() { return { a: 1 }; } }
`,
	"src/app.ts": appWith("[CreateModule([Home])]", {
		before: `import type { NextFunction, Request, Response } from "express";
import { Home } from "./home";
import { Service } from "./service";
class AppError extends Error { constructor(message: string, readonly status: number) { super(message); } }
const service = new Service();
void [service, AppError];
${declared}`,
		configure: "this.Middleware.add(mw);",
	}),
});
const mw = (body: string): string =>
	`const mw = async (req: Request, res: Response, next: NextFunction) => { ${body} };`;

it.each([
	[
		"an error of a function",
		`function check(req: Request) { if (!req.headers["x-t"]) throw new AppError("No such page", 404); }
${mw("check(req); next();")}`,
	],
	[
		"an error of a class",
		mw("req.t = await service.load(req.params.id); next();"),
	],
	[
		"an answer before next()",
		mw('if (!req.headers["x-t"]) res.status(404).json({}); next();'),
	],
	[
		"one of a list",
		`const all = [${mw("next();").slice(11, -1)}];\nconst mw = all[0];`,
	],
])("does not open a route behind %s", (_, declared) => {
	const { findings, modules } = run(project(added(declared)), {
		without: ["mw"],
	});
	expect(
		findings.filter(({ rule }) => rule === "auth-provider"),
	).toMatchObject([{ level: "blocked", module: "AppModule" }]);
	expect(modules).toMatchObject([{ status: "blocked" }]);
});

it("opens a route behind middleware that passes every request on", () => {
	const { findings, modules } = run(
		project(
			added(
				mw(`try { req.t = await service.load(req.params.id); } catch { req.t = undefined; }
res.setHeader("x-a", "1");
const at = Date.now();
res.on("finish", () => console.log(req.url, Date.now() - at));
next();`),
			),
		),
		{ without: ["mw"] },
	);
	expect(findings.filter(({ level }) => level === "blocked")).toEqual([]);
	expect(modules).toMatchObject([{ status: "ready" }]);
});
