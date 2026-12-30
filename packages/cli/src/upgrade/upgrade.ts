/**
 * The readiness report: group a v4 project's classes into slices (a module
 * with everything it injects), check each, and let a slice wait where one
 * that stays on v4 shares a class with it or serves a route it would hide.
 * What is left is rewritten in memory, with the application, and is ready once
 * that compiles. While modules stay on v4 the project is on both versions.
 */

import { existsSync, readFileSync } from "node:fs";
import type TS from "typescript";
import { type AppReading, AppRules, type Opening } from "./app-rules";
import {
	type AppFacts,
	ClassRules,
	joinPath,
	type Report,
	type Route,
	short,
} from "./class-rules";
import { type Class, Classes } from "./classes";
import { type FileEdits, FORMAT_FIRST, OverlapError, unified } from "./edits";
import {
	type Finding,
	type ModuleReport,
	RULES_PAGE,
	type UpgradeReport,
} from "./findings";
import { reaches, readsOnLoad } from "./env-order";
import { byHand, whyAuth, ANY_CASE, REFUSE_FIRST } from "./express";
import { LoadOrder } from "./load-order";
import { dirname, join, relative } from "./paths";
import {
	ADAPTER,
	CORE,
	ProjectFiles,
	V5_ALONE,
	V5_BESIDE_V4,
} from "./project-files";
import { oldMicro, Project, V4_MODULE } from "./project";
import { type NewError, compiles, newErrors } from "./proof";
import { ownEnv, ownEnvEdits } from "./own-env";
import { Rewrite } from "./rewrite";
import {
	authRules,
	type PrincipalRules,
	refusesItself,
	roleRules,
} from "./roles";
import { UpgradeError } from "./upgrade-error";
import type { Listed } from "./mixed";
import type { WritePlan } from "./write";
import { allOfV4 } from "../check/run-check";
import {
	controllersIn,
	customScopesIn,
	loadedFrom,
	SCOPE_FIX,
	SCOPE_WHY,
} from "../check/custom-scopes";
import { closedV5Routes } from "./v5-routes";
import { ADMIN_ROLE, OWN_MODULE } from "./names";
import { getRunScriptCommand } from "../utils/package-manager-commands";
import { installLine, packageManagerOf } from "../utils/project-packages";
import { covers } from "../utils/route-covers";

export { covers };

export interface UpgradeOptions {
	cwd: string;
	/** Modules to move; empty for all. */
	modules: ReadonlyArray<string>;
	/** Middleware whose loss is accepted. */
	without: ReadonlyArray<string>;
	/** Said in the report. Writing is up to the caller, with its `plan`. */
	write?: boolean;
}

/** A module, with everything it injects: all of it moves, or none of it. */
interface Slice {
	name: string;
	node: TS.Node;
	/** What the module lists. */
	listed: Set<Class>;
	/** Of those, the handlers it does not name: v4 found them by their import. */
	found: Set<Class>;
	/** What it lists, and everything that has to move with it. */
	classes: Set<Class>;
	routes: Array<Route>;
	/** Named on the command line, or none was. */
	selected: boolean;
	blocked: boolean;
}

/** The most errors shown for one module: the first ones tell why. */
const SHOWN_ERRORS = 5;
/** The most files named for a package that stays. */
const SHOWN_USES = 10;
const AGAIN = "Then run upgrade again.";
/** v4 asked the principal, v5 takes what `authenticate()` returns for the answer. */
const NO_CALLER =
	"authenticate() returns undefined for every caller whom isAuthenticated() answered no for.";

export function upgrade(options: UpgradeOptions): UpgradeReport {
	return new Upgrade(Project.open(options.cwd), options).run();
}

class Upgrade {
	private readonly classes: Classes;
	private readonly findings: Array<Finding> = [];
	private readonly slices: Array<Slice> = [];
	/** Something in the application itself blocks every module. */
	private appBlocked = false;
	/** `combineModules()` calls, and the modules in each. */
	private readonly combined = new Map<TS.CallExpression, Array<Slice>>();
	/** The types written on lists of modules, and the modules in each. */
	private readonly listTypes = new Map<TS.TypeNode, Array<Slice>>();
	/** What the ready modules become. */
	private edits: ReadonlyMap<TS.SourceFile, FileEdits> = new Map();
	private unfinished: ReadonlySet<TS.SourceFile> = new Set();
	/** The edits of package.json, tsconfig.json and expressots.config.ts. */
	private readonly fileEdits = new Map<TS.SourceFile, FileEdits>();
	/** Files that are not there yet, by name. */
	private created: ReadonlyMap<string, string> = new Map();
	/** What stays in package.json that only v4 needed, and why. */
	private keeps: Array<string> = [];
	private rules!: ClassRules;
	private reading!: AppReading;
	/** v5's `Authenticator`, if the application has the one it can have. */
	private authenticatorClass?: Class;
	/** Whether the application has an authenticator, v4's or v5's. */
	private authenticates = false;
	/** Everything moves, the application with it. */
	private isWhole = false;
	/** The modules each entry of a list brings, for `createApp([…])`. */
	private readonly lists = new Map<TS.Node, Array<Slice>>();
	/** What v4's class needs as long as it is there: its authenticator, and what that injects. */
	private readonly appClasses = new Set<Class>();
	private readonly ownFiles: ProjectFiles;
	private loadOrder?: LoadOrder;
	private isCompared = false;
	/** The routes of the modules on v5 already, by what `createApp()` compares. */
	private served: ReadonlyArray<Served> = [];

	constructor(
		private readonly p: Project,
		private readonly options: UpgradeOptions,
	) {
		this.classes = new Classes(p);
		this.ownFiles = new ProjectFiles(p);
	}

	run(): UpgradeReport {
		const unresolved = this.p.unresolved();
		const core = unresolved.find(({ text }) => V4_MODULE.test(text));
		if (core)
			throw new UpgradeError(
				`${this.at(core)} imports "${core.text}", and its types are not there, so upgrade cannot read this project.`,
				`Install the project's packages (${installLine(this.p.root, this.p.root)}). If the package is linked from a checkout, build it there. Then run upgrade again.`,
			);
		const done = this.v5Modules();
		const app = this.appClass();
		// Outside the sources only where nothing is found in them.
		const wrong = this.p.syntaxError(!app && done.length === 0);
		if (wrong)
			throw new UpgradeError(
				`${wrong.file}:${wrong.line} is not valid TypeScript, so upgrade cannot read this project. ${wrong.message}`,
				"Correct it, so that the project compiles. Then run upgrade again.",
			);
		if (!app && done.length === 0 && unresolved.length > 0)
			throw new UpgradeError(
				`No class here extends AppExpress, but ${this.at(unresolved[0])} imports "${unresolved[0].text}", which is not there.`,
				"Install the project's packages, or restore the file. Then run upgrade again.",
			);
		if (!app && done.length === 0)
			throw new UpgradeError(
				`No class here extends AppExpress, so this is not a v4 application upgrade can read. It looked in ${this.p.lookedIn()}.`,
				`An application made with micro() or createMicroAPI() has no modules to move, and stays on v4's API with 5.0: ${allOfV4(this.p.root)} Otherwise check sourceRoot in expressots.config.ts and include in tsconfig.json.`,
			);
		for (const from of unresolved)
			this.reporter("*")(
				"blocked",
				"unresolved-import",
				from,
				`"${from.text}" is not there, so what it exports has no type, and upgrade could miss a problem.`,
				from.text.startsWith(".")
					? "Restore the file, or generate it if a tool writes it."
					: `Install the project's packages (${installLine(this.p.root, this.p.root)}).`,
			);
		if (app && this.p.isCore5)
			throw new UpgradeError(
				`${this.p.name(app)}, ${this.at(app)}, is a v4 application, and the installed @expressots/core is v5's own, so v4's types are not there to read.`,
				`${allOfV4(this.p.root)} Then run upgrade again.`,
			);
		if (app) this.read(app);
		const old = this.slices.length > 0 && oldMicro(this.p.root);
		if (old)
			this.reporter("*")(
				"blocked",
				"type-error",
				{ file: "package.json", line: 1 },
				old.message,
				`${old.fix}.`,
			);
		if (app) this.foundNone(app, done);
		this.select(done);
		if (app) {
			this.prove(app);
			this.projectFiles(app);
		} else this.moveFiles();
		return this.report(done);
	}

	/** No module and nothing that says why: not a project that is done. */
	private foundNone(app: Class, done: ReadonlyArray<ModuleReport>): void {
		if (
			this.slices.length > 0 ||
			done.length > 0 ||
			this.reading.v5 ||
			this.findings.some(({ level }) => level === "blocked")
		)
			return;
		throw new UpgradeError(
			`upgrade found no module: configContainer() of ${this.p.name(app)}, ${this.at(app)}, lists none, and no createModule() of v5 is in ${this.p.lookedIn()}.`,
			"List the modules in it: this.configContainer([UserModule, …]). If they are in another folder, check sourceRoot in expressots.config.ts and include in tsconfig.json. Then run upgrade again.",
		);
	}

	private at(node: TS.Node): string {
		const { file, line } = this.p.place(node);
		return `${file}:${line}`;
	}

	// ── Reading ────────────────────────────────────────────────────────

	/** The class `bootstrap()` starts, or the only one that extends `AppExpress`. */
	private appClass(): Class | undefined {
		const { p } = this;
		const { ts } = p;
		const found: Array<Class> = [];
		let started: Class | undefined;
		for (const file of p.files) {
			if (!p.isSource(file)) continue;
			p.walk(file, (node) => {
				if (ts.isClassDeclaration(node)) {
					const base = this.classes.extended(node);
					if (base && p.origin(base)?.name === "AppExpress")
						found.push(node);
				} else if (
					p.v4Call(node) === "bootstrap" &&
					(node as TS.CallExpression).arguments[0]
				)
					started = p.classOf(
						(node as TS.CallExpression).arguments[0],
					);
			});
		}
		if (started && found.includes(started)) return started;
		// `class App extends BaseApp`, where that one extends AppExpress.
		const base = found.find(
			(one) => started && this.classes.bases(started).includes(one),
		);
		if (started && base) {
			const [name, above] = [started, base].map((one) => p.name(one));
			throw new UpgradeError(
				`${this.at(started)} starts ${name}, which extends ${above}, and only ${above} extends AppExpress. upgrade reads the application from one class.`,
				`Move the hooks and fields of ${above} into ${name}, those that ran by super first, and write class ${name} extends AppExpress. Then run upgrade again.`,
			);
		}
		return found[0];
	}

	private read(app: Class): void {
		const { p, classes } = this;
		const reading = (this.reading = new AppRules(
			p,
			app,
			this.options.without,
			this.reporter("*"),
		).check());
		if (reading.modules) this.modules(reading.modules);

		const authenticators = this.authenticators();
		this.authenticates = reading.v5
			? // An application that is there denies by default if it has guards.
				(reading.v5.options?.properties.some(
					(one) => one.name?.getText() === "guards",
				) ?? false)
			: reading.authProvider !== undefined || authenticators.length > 0;
		const facts: AppFacts = {
			prefix: reading.prefix,
			authProvider: reading.authProvider,
			authenticators,
			authenticates: this.authenticates,
			hasCookies: reading.parsed.cookies,
			inferred: this.inferred(app),
		};
		for (const slice of this.slices) this.close(slice, facts);
		this.placeOrphans(facts);

		// Each class is checked once, for the module that lists it, or else
		// the first that needs it: the others then wait for that module.
		const rules = (this.rules = new ClassRules(p, classes, facts));
		if (facts.authenticators.length === 1)
			[this.authenticatorClass] = facts.authenticators;
		if (facts.authProvider)
			for (const node of this.reached(facts.authProvider))
				this.appClasses.add(node);
		const checked = new Set<Class>();
		const check = (slice: Slice, node: Class): void => {
			if (checked.has(node)) return;
			checked.add(node);
			slice.routes.push(
				...rules.check(
					node,
					slice.listed.has(node),
					this.reporter(slice.name, slice),
				),
			);
		};
		for (const slice of this.slices)
			for (const node of slice.listed)
				if (slice.classes.has(node)) check(slice, node);
		const files = new Set<TS.SourceFile>([app.getSourceFile()]);
		for (const slice of this.slices) {
			for (const node of slice.classes) {
				check(slice, node);
				const file = node.getSourceFile();
				if (files.has(file)) continue;
				files.add(file);
				rules.checkAround(file, this.reporter(slice.name, slice));
			}
		}
		// Once the routes of every module are known.
		for (const slice of this.slices)
			this.authenticator(slice, rules, facts);
		if (this.authenticatorClass)
			rules.authenticatorBase(
				this.authenticatorClass,
				this.reporter("*"),
			);
		// One on a route has a finding of its own, which says what to do.
		const { known } = reading.mistyped;
		const names = reading.mistyped.names.filter(
			(name) => !rules.onRoutes.has(name),
		);
		if (names.length > 0)
			throw new UpgradeError(
				`--without names ${names.join(", ")}, and this application has no middleware of that name.`,
				known.length > 0
					? `Name what it has: ${known.join(", ")}.`
					: "It has none that would be lost. Take --without away.",
			);
		this.served = this.servedRoutes();
		this.unlistedControllers();
		this.bodies(app);
	}

	/** Whether v4 validates a body by the class its type names. */
	private inferred(app: Class): string {
		const { p } = this;
		const { ts } = p;
		let call: TS.CallExpression | undefined;
		p.walk(app, (node) => {
			if (
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				node.expression.name.text === "addValidation"
			)
				call ??= node;
		});
		const options = call && p.literal(call.arguments[0]);
		const isOff =
			!call ||
			(options as { autoDetection?: unknown } | undefined)
				?.autoDetection === false;
		if (isOff || !p.options.emitDecoratorMetadata)
			return `v4 does not apply them here, since the decorator names no class and ${isOff ? "configureServices() has no this.Middleware.addValidation() that goes by types" : "emitDecoratorMetadata is off in tsconfig.json"}: a schema will refuse bodies v4 takes.`;
		return "v4 applies them where the build emits the types: tsc does, with emitDecoratorMetadata, and tsx does not. Where it does not, a schema will refuse bodies v4 takes.";
	}

	/** v5 reads a route's body without being told; v4 has to be. */
	private bodies(app: Class): void {
		const { json, forms } = this.reading.parsed;
		if (json && forms) return;
		const { p } = this;
		const reader = this.slices
			.flatMap(({ classes }) => [...classes])
			.flatMap((node) => [...node.members])
			.find(
				(member) =>
					p.ts.isMethodDeclaration(member) &&
					member.parameters.some(
						(one) => p.v4(one, "validatedBody", "body").length > 0,
					),
			);
		if (reader)
			this.reporter("*")(
				"changed",
				"body-parsing",
				app,
				`v4 is not told to read ${json ? "form" : forms ? "JSON" : "any"} bodies, so a route that takes one refuses them. v5 reads JSON and forms where a route has a body schema.`,
				"Nothing to do if they should be read. Else check content-type in an interceptor.",
			);
	}

	/** Findings for a module, or for all of them (`"*"`). */
	private reporter(module: string | undefined, slice?: Slice): Report {
		return (level, rule, at, message, fix, about) => {
			this.findings.push({
				level,
				rule,
				...(module === undefined ? {} : { module }),
				...("kind" in at ? this.p.place(at) : at),
				message,
				fix:
					level === "blocked" && !fix.includes("run upgrade again")
						? `${fix} ${AGAIN}`
						: fix,
				...(about ? { about } : {}),
			});
			if (level !== "blocked") return;
			if (slice) slice.blocked = true;
			else if (module === "*") this.appBlocked = true;
		};
	}

	// ── Modules ────────────────────────────────────────────────────────

	/** The modules given to `configContainer()`, through names, arrays and `combineModules()`. */
	private modules(node: TS.Expression): Array<Slice> {
		const found = this.modulesOf(node);
		this.lists.set(node, found);
		return found;
	}

	private modulesOf(node: TS.Expression): Array<Slice> {
		const { p } = this;
		const { ts } = p;
		const target = p.unwrap(node);
		if (ts.isSpreadElement(target)) return this.modules(target.expression);
		const value = p.valueOf(target);
		if (ts.isArrayLiteralExpression(value)) {
			const found = value.elements.flatMap((one) => this.modules(one));
			const { parent } = value;
			if (ts.isVariableDeclaration(parent) && parent.type)
				this.listTypes.set(parent.type, found);
			return found;
		}
		const named =
			ts.isIdentifier(target) && target !== value
				? target.text
				: undefined;
		const call = p.v4Call(value);
		if (call === "combineModules") {
			const found = (value as TS.CallExpression).arguments.flatMap(
				(module) => this.modules(module),
			);
			this.combined.set(value as TS.CallExpression, found);
			return found;
		}
		// On v5 already: `v5Modules()` reports it.
		if (
			ts.isCallExpression(value) &&
			p.origin(value.expression)?.api === "v5"
		)
			return [];
		// The same module twice, as in two combined ones, is one slice.
		const known = this.slices.find((slice) => slice.node === value);
		if (known) return [known];
		const slice: Slice = {
			name: this.unused(named ?? "AppModule"),
			node: value,
			listed: new Set(),
			found: new Set(),
			classes: new Set(),
			routes: [],
			selected: true,
			blocked: false,
		};
		this.slices.push(slice);
		const report = this.reporter(slice.name, slice);
		if (call !== "CreateModule") {
			report(
				"blocked",
				"unknown-code",
				value,
				`upgrade does not know this module: \`${short(value.getText())}\`.`,
				"Write it as CreateModule([UserController, …]) in this project.",
			);
			return [slice];
		}
		const args = (value as TS.CallExpression).arguments;
		if (args.length > 1)
			report(
				"blocked",
				"unknown-code",
				value,
				`CreateModule() of ${slice.name} has a scope or bindings after its list. v5's createModule() takes the list alone.`,
				`Take it out, and mark each class. Where the scope is one of your own, register each ${SCOPE_FIX}`,
			);
		this.entries(args[0], slice, report);
		return [slice];
	}

	private entries(
		node: TS.Expression | undefined,
		slice: Slice,
		report: Report,
	): void {
		if (!node) return;
		const { p } = this;
		const { ts } = p;
		const value = p.valueOf(node);
		if (ts.isArrayLiteralExpression(value)) {
			for (const element of value.elements) {
				if (ts.isSpreadElement(element)) {
					this.entries(element.expression, slice, report);
					continue;
				}
				const found = p.classOf(element);
				if (found) slice.listed.add(found);
				else
					report(
						"blocked",
						"unknown-code",
						element,
						`${slice.name} lists \`${short(element.getText())}\`, which is not a class of this project.`,
						"List only classes of the project.",
					);
			}
			return;
		}
		report(
			"blocked",
			"unknown-code",
			node,
			`The list of ${slice.name} is not an array written in the code.`,
			"Write it as CreateModule([UserController, …]).",
		);
	}

	private unused(name: string): string {
		const taken = (one: string) =>
			this.slices.some((slice) => slice.name === one);
		if (!taken(name)) return name;
		let n = 2;
		while (taken(`${name}${n}`)) n++;
		return `${name}${n}`;
	}

	/** Everything that has to move with what a slice lists. */
	private close(slice: Slice, facts: AppFacts): void {
		// v4's authenticator is never rewritten: it stays behind, and what only it
		// needs with it, wherever in its list the module names it.
		const listed = [...slice.listed].filter(
			(node) => node !== facts.authProvider,
		);
		for (const node of this.reached(...listed))
			if (node !== facts.authProvider) slice.classes.add(node);
	}

	/** Classes, and everything they need. */
	private reached(...from: Array<Class>): Set<Class> {
		const found = new Set<Class>();
		const { authProvider } = this.reading;
		for (let node = from.pop(); node; node = from.pop()) {
			if (found.has(node)) continue;
			found.add(node);
			if (node !== authProvider || found.size === 1)
				from.push(...this.classes.related(node));
		}
		return found;
	}

	/**
	 * v4 finds an event handler, or a class with `bootstrap()`, wherever it
	 * is imported. v5 knows what a module lists or injects.
	 */
	private placeOrphans(facts: AppFacts): void {
		const { p, classes } = this;
		const placed = (node: Class): boolean =>
			this.slices.some((slice) => slice.classes.has(node));
		for (const [event, handlers] of classes.handlers)
			for (const slice of this.slices) {
				if (!slice.classes.has(event)) continue;
				for (const handler of handlers) {
					if (placed(handler)) continue;
					slice.listed.add(handler);
					slice.found.add(handler);
					this.close(slice, facts);
				}
			}
		for (const node of classes.all) {
			if (
				placed(node) ||
				node === facts.authProvider ||
				classes.controllers.has(node)
			)
				continue;
			const what = classes.isHandler(node)
				? "handles an event"
				: ["bootstrap", "shutdown"].some((name) =>
							classes.method(node, name),
					  )
					? "has bootstrap() or shutdown()"
					: undefined;
			if (what)
				this.reporter("*")(
					"blocked",
					"unknown-code",
					node,
					`${p.name(node)} ${what}, and no module lists or injects it. v4 finds it by its import; v5 would never create it.`,
					`List it in the module it belongs to: CreateModule([…, ${p.name(node)}]).`,
				);
		}
	}

	private unlistedControllers(): void {
		const { p } = this;
		for (const node of this.classes.controllers) {
			if (this.slices.some((slice) => slice.classes.has(node))) continue;
			this.reporter(undefined)(
				"blocked",
				"unlisted-controller",
				node,
				`No module given to configContainer() lists ${p.name(node)}, so it is left alone: upgrading must not open a route.`,
				`List it: CreateModule([…, ${p.name(node)}]). Or delete it, if it is not meant to be served.`,
			);
		}
	}

	// ── The authenticator ──────────────────────────────────────────────

	/** Classes that implement v5's `Authenticator`, which the user writes. */
	private authenticators(): Array<Class> {
		const { p } = this;
		const { ts } = p;
		const found: Array<Class> = [];
		for (const file of p.files) {
			if (!p.isSource(file)) continue;
			p.walk(file, (node) => {
				if (!ts.isClassDeclaration(node)) return;
				const implemented = (node.heritageClauses ?? [])
					.filter(
						({ token }) =>
							token === ts.SyntaxKind.ImplementsKeyword,
					)
					.flatMap(({ types }) => [...types]);
				if (
					implemented.some(({ expression }) => {
						const origin = p.origin(expression);
						return (
							origin?.api === "v5" &&
							origin.name === "Authenticator"
						);
					})
				)
					found.push(node);
			});
		}
		return found;
	}

	private authenticator(
		slice: Slice,
		rules: ClassRules,
		facts: AppFacts,
	): void {
		const { p, classes } = this;
		const guarded = [...slice.classes].find((node) =>
			rules.needsAuthenticator(node),
		);
		const report = this.reporter(slice.name, slice);
		if (facts.authenticators.length === 1) {
			const opened = this.isClosed ? [] : this.opened([slice]);
			if (opened.length > 0)
				report(
					"blocked",
					"auth-provider",
					this.reading.v5!.call,
					`Only a middleware v5 does not run keeps callers out of ${opened.join(", ")}, and createApp() has no guard that would.`,
					"Give createApp() authenticate and guards: [requireAuth()]. Then only a route with public: true is open. If a route is meant for everyone, take the middleware off its path in v4 first.",
				);
			return;
		}
		if (facts.authenticators.length > 1)
			return report(
				"blocked",
				"auth-provider",
				facts.authenticators[1],
				`${facts.authenticators.map((node) => p.name(node)).join(" and ")} both implement Authenticator, and an application has one.`,
				"Keep one.",
			);
		const v4 = facts.authProvider;
		// Without an authenticator nothing can stand in for that middleware:
		// the routes would be open to anyone, so they wait.
		const opened =
			this.reading.v5 && this.isClosed ? [] : this.opened([slice]);
		if (!guarded && opened.length === 0) return;
		const who = guarded
			? `The guards of ${p.name(guarded)}`
			: `The routes of ${slice.name} that only a middleware kept closed (${opened.join(", ")})`;
		// The same for every module, so that the report says it once.
		const asked =
			this.principalRules([slice]).length > 0
				? this.principalRules(
						this.slices.filter(({ selected }) => selected),
					)
				: [];
		report(
			"blocked",
			"auth-provider",
			(v4 && classes.method(v4, "getUser")) ??
				v4 ??
				guarded ??
				this.reading.openings[0].node,
			(v4
				? `${who} need an authenticator, and ${p.name(v4)}.getUser() reads Express's request. It is never rewritten: a caller v4 treats as anonymous must not become a signed-in one.`
				: `${who} need an authenticator, and the application names none.`) +
				asked.map(({ message }) => ` ${message}`).join(""),
			asked.map(({ fix }) => `${fix} `).join("") +
				(guarded
					? ""
					: "If these are meant for everyone, take the middleware off their path in v4 first. Else: ") +
				'Add a class next to it, marked @provideSingleton() from "@expressots/core/next", that implements Authenticator from there: authenticate(request) returns { details, roles }, or undefined for an anonymous caller.' +
				(this.plainCaller(
					this.slices.filter(({ selected }) => selected),
				)
					? ` ${NO_CALLER}`
					: "") +
				" upgrade finds it and passes it to createApp(). Let it inject no v4 class with constructor parameters: until that class moves this is a type error, so write a copy without them, marked @provideSingleton() of v5.",
			who,
		);
	}

	// ── Settling ───────────────────────────────────────────────────────

	/** Modules that are v5's already: `createModule()` of `@expressots/core/next`. */
	private v5Modules(): Array<ModuleReport> {
		const { p } = this;
		const { ts } = p;
		const found: Array<ModuleReport> = [];
		for (const file of p.files) {
			if (!p.isSource(file)) continue;
			p.walk(file, (node) => {
				if (!ts.isCallExpression(node)) return;
				const origin = p.origin(node.expression);
				if (origin?.api !== "v5" || origin.name !== "createModule")
					return;
				const files = new Set([p.path(file)]);
				const list = node.arguments[0] && p.valueOf(node.arguments[0]);
				if (list && ts.isArrayLiteralExpression(list))
					for (const element of list.elements) {
						const entry = p.classOf(element);
						if (entry) files.add(p.path(entry.getSourceFile()));
					}
				found.push({
					name:
						ts.isVariableDeclaration(node.parent) &&
						ts.isIdentifier(node.parent.name)
							? node.parent.name.text
							: "AppModule",
					status: "v5",
					files: [...files].sort(),
				});
			});
		}
		return found;
	}

	private select(done: ReadonlyArray<ModuleReport>): void {
		const { modules } = this.options;
		if (modules.length === 0) return;
		const names = [...this.slices, ...done].map(({ name }) => name);
		const wrong = modules.filter((name) => !names.includes(name));
		if (wrong.length > 0)
			throw new UpgradeError(
				`This application has no module ${wrong.join(", ")}.`,
				names.length > 0
					? `Name one of: ${names.join(", ")}.`
					: "upgrade found none at all. Run expressots upgrade without a name: it says what is in the way.",
			);
		for (const slice of this.slices)
			slice.selected = modules.includes(slice.name);
	}

	/**
	 * Blocking one slice can block another, so this repeats until nothing
	 * changes. A slice that was not selected stays on v4 as a blocked one
	 * does.
	 */
	private settle(): void {
		for (let changed = true; changed;) {
			changed = false;
			for (const slice of this.slices) {
				if (stays(slice)) continue;
				for (const other of this.slices) {
					if (other === slice || !stays(other)) continue;
					if (this.shares(slice, other) || this.hides(slice, other))
						changed = true;
				}
				if (!stays(slice) && this.sharesWithApp(slice)) changed = true;
			}
			// Also of modules something else blocks: it would only come later.
			if (!changed && !this.isCompared) {
				this.isCompared = changed = true;
				this.swaps(this.slices.filter(({ selected }) => selected));
			}
		}
	}

	/**
	 * Rewrite what can move, and check that it compiles. An error blocks its
	 * module, which can hold back others, so this repeats until what is left
	 * has none.
	 */
	private prove(app: Class): void {
		for (;;) {
			this.settle();
			const moving = this.slices.filter((slice) => !stays(slice));
			// The last module may have gone by hand, and left v4's class.
			const isLast = this.slices.length === 0 && this.reading?.v5;
			if ((moving.length === 0 && !isLast) || this.appBlocked) return;
			const isWhole = moving.length === this.slices.length;
			const all = (slices: ReadonlyArray<Slice>): boolean =>
				slices.length > 0 && !slices.some(stays);
			const rewrite = new Rewrite(
				this.p,
				this.classes,
				moving.map((slice) => ({
					...slice,
					listed: new Set(
						[...slice.listed].filter(
							(node) => !slice.found.has(node),
						),
					),
					report: this.reporter(slice.name, slice),
				})),
				{
					app,
					application: {
						reading: this.reading,
						authenticator: this.authenticatorClass,
						authenticates: this.authenticates,
						stays: !isWhole,
						entries: this.listed(),
						moving: new Set(moving.map(({ node }) => node)),
					},
					authProvider: this.reading.authProvider,
					report: this.reporter("*"),
					authenticates: this.authenticates,
					closed: new Set(
						this.reading.openings
							.filter(({ isAuth }) => isAuth)
							.flatMap((opening) =>
								this.behind(opening, moving).map(
									({ node }) => node,
								),
							),
					),
					reached: new Set(
						this.slices.flatMap((slice) => [...slice.classes]),
					),
					combined: keysWhere(this.combined, all),
					listTypes: keysWhere(this.listTypes, all),
					staying: this.stayingCode(),
				},
				this.rules,
			);
			let edits: Map<TS.SourceFile, FileEdits>;
			let errors: Array<NewError>;
			let created: Map<string, string>;
			try {
				edits = rewrite.run();
				if (this.appBlocked || moving.some(stays)) continue;
				if (!isWhole && !this.canAuthenticate(moving)) return;
				created = new Map(rewrite.created);
				const owned = new Map(edits);
				const made = new Map(created);
				if (isWhole) this.ownEnv(made, owned);
				errors = this.proveProject(owned, made, isWhole);
				if (errors.length === 0) {
					edits = owned;
					created = made;
				} else if (isWhole) {
					// The import of `loadEnvSync` may be what brings Node's types.
					errors = this.proveProject(edits, created, isWhole);
				}
			} catch (error) {
				if (!(error instanceof OverlapError)) throw error;
				this.fileEdits.clear();
				this.overlap(error, moving);
				continue;
			}
			if (errors.length === 0) {
				if (this.appBlocked) continue;
				this.edits = edits;
				this.unfinished = rewrite.unfinished;
				this.created = created;
				this.isWhole = isWhole;
				return;
			}
			this.fileEdits.clear();
			this.blame(errors, moving, edits, app);
			// Whatever the reason, a round that blocked nothing would only
			// come again: what is wrong is the application's then.
			if (!this.appBlocked && !moving.some(stays))
				for (const error of errors.slice(0, SHOWN_ERRORS))
					this.typeError("*", error, true);
		}
	}

	/** `lists`, with what the rewrite reports a module by. */
	private listed(): Map<TS.Node, Array<Listed>> {
		return new Map(
			[...this.lists].map(([entry, slices]) => [
				entry,
				slices.map((slice) => ({
					node: slice.node,
					report: this.reporter(slice.name, slice),
				})),
			]),
		);
	}

	/** Whether v5's half can make the authenticator, while v4 keeps the rest. */
	private canAuthenticate(moving: ReadonlyArray<Slice>): boolean {
		const node = this.authenticatorClass;
		if (!node) return true;
		const left = [...this.reached(node)].filter(
			(one) =>
				one !== this.reading.authProvider &&
				this.classes.all.includes(one) &&
				!moving.some(({ classes }) => classes.has(one)),
		);
		if (left.length === 0) return true;
		const names = listed(left.map((one) => this.p.name(one)));
		// Where only v4's authenticator holds the class back, what lets its
		// module move is said there, and clears this too.
		const held = this.slices.find(
			(slice) =>
				left.every((one) => slice.classes.has(one)) &&
				this.findings.some(
					({ module, rule, waitsFor }) =>
						module === slice.name &&
						rule === "shared-class" &&
						!waitsFor,
				),
		);
		const holders = this.slices.filter(
			(slice) =>
				stays(slice) && left.some((one) => slice.classes.has(one)),
		);
		const isOne = left.length === 1;
		const own = `write ${names} once more under ${isOne ? "another name" : "other names"}, marked @provideSingleton() of "@expressots/core/next", and inject the ${isOne ? "copy" : "copies"} in ${this.p.name(node)}`;
		this.reporter("*")(
			"blocked",
			"auth-provider",
			node,
			`${this.p.name(node)} needs ${names}, still on v4, so the v5 application cannot make it.`,
			held
				? `Do what the shared-class finding of ${held.name} says: this one goes with it.`
				: holders.length > 0
					? `Clear the findings of ${listed(holders.map(({ name }) => name))}, or ${own}.`
					: `${own[0].toUpperCase()}${own.slice(1)}.`,
		);
		return false;
	}

	/** What names v4 for the modules it keeps: their `CreateModule()`, and lists that have one. */
	private stayingCode(): Array<TS.Node> {
		const some = (slices: ReadonlyArray<Slice>): boolean =>
			slices.some(stays);
		return [
			...this.slices
				.filter(stays)
				.map(({ node }) =>
					this.p.ts.isVariableDeclaration(node.parent)
						? node.parent
						: node,
				),
			...keysWhere(this.listTypes, some),
			...keysWhere(this.combined, some).map(
				({ expression }) => expression,
			),
		];
	}

	/** The modules v4 keeps, by name. */
	private staying(): string {
		return this.slices
			.filter(stays)
			.map(({ name }) => name)
			.join(", ");
	}

	/**
	 * The application, with the project's own files. Once all of it is v5's,
	 * v4's decorator settings go if nothing needs them and the code compiles
	 * without them.
	 */
	private proveProject(
		edits: ReadonlyMap<TS.SourceFile, FileEdits>,
		created: ReadonlyMap<string, string>,
		isWhole: boolean,
	): Array<NewError> {
		const { p, ownFiles } = this;
		if (!ownFiles.config(this.fileEdits)) {
			this.reporter("*")(
				"blocked",
				"unknown-code",
				{ file: "expressots.config.ts", line: 1 },
				'upgrade adds preview: "v5" to the object with sourceRoot or entryPoint, and finds none.',
				"Write the config as an object in this file.",
			);
			return [];
		}
		const all = new Map(edits);
		for (const [file, edit] of this.fileEdits)
			if (p.files.includes(file)) all.set(file, edit);
		const errors = (options?: TS.CompilerOptions): Array<NewError> =>
			newErrors(p, all, created, options).filter(
				({ code, message }) =>
					// Added to package.json, and not installed yet. `--write`
					// asks for it first.
					code !== 2307 || !message.includes("'@expressots/micro/"),
			);
		const moved = new Set(
			this.slices.flatMap(({ classes }) => [...classes]),
		);
		const foreign = isWhole
			? this.foreignDecorator((node) => moved.has(node))
			: undefined;
		const standard =
			foreign || !isWhole ? undefined : ownFiles.standardDecorators();
		const texts = new Map(created);
		for (const [file, edit] of all) texts.set(file.fileName, edit.apply());
		if (standard && errors(standard.options).length === 0)
			this.fileEdits.set(standard.file, standard.edits);
		else {
			const found = errors();
			if (found.length > 0) return found;
			if (foreign && p.options.experimentalDecorators)
				this.legacyFinding(foreign);
		}
		const kept = ownFiles.manifest(texts, this.fileEdits, !isWhole);
		// v4's authenticator has a finding of its own.
		const own = this.reading.authProvider?.getSourceFile();
		this.keeps = isWhole
			? this.kept(
					kept.filter(
						({ uses }) =>
							uses.length !== 1 || uses[0].file !== own?.fileName,
					),
				)
			: [];
		return [];
	}

	/**
	 * `loadEnvSync()` is v4's, and all that would keep its packages. Where the
	 * new text does not compile, as without Node's types, the call stays.
	 */
	private ownEnv(
		created: Map<string, string>,
		edited: Map<TS.SourceFile, FileEdits>,
	): void {
		const { p } = this;
		for (const [name, text] of created) {
			const own = ownEnv(p.ts, name, text);
			if (own !== text && compiles(p, name, own)) created.set(name, own);
		}
		for (const file of p.files) {
			if (!p.isSource(file) || edited.has(file)) continue;
			const edits = p.edit(file);
			for (const { start, end, text } of ownEnvEdits(p.ts, file))
				edits.replace(start, end, text);
			if (!edits.isEmpty && compiles(p, file.fileName, edits.apply()))
				edited.set(file, edits);
		}
	}

	/** The class on v5 is done; what v4 needed may have gone since. */
	private moveFiles(): void {
		const { p, ownFiles } = this;
		const before = new Map<TS.SourceFile, FileEdits>();
		this.ownEnv(new Map(), before);
		const kept = ownFiles.manifest(
			new Map(
				[...before].map(([file, edits]) => [
					file.fileName,
					edits.apply(),
				]),
			),
			before,
		);
		this.keeps = this.kept(kept);
		if (!ownFiles.isPure) {
			// v4's packages at 5, with v5's names beside them.
			ownFiles.manifest(new Map(), this.fileEdits, true);
			return;
		}
		for (const [file, edits] of before) this.fileEdits.set(file, edits);
		// Only where the adapter goes: another setting is the project's choice.
		if (!ownFiles.hasAdapter) return;
		const foreign = this.foreignDecorator();
		const standard = foreign ? undefined : ownFiles.standardDecorators();
		if (foreign && p.options.experimentalDecorators)
			this.legacyFinding(foreign);
		if (
			standard &&
			newErrors(p, new Map(), new Map(), standard.options).length === 0
		)
			this.fileEdits.set(standard.file, standard.edits);
	}

	/** What a package that stays is for, and what still names one that goes. */
	private kept(kept: ReturnType<ProjectFiles["manifest"]>): Array<string> {
		return kept.map(({ name, uses, list }) => {
			if (list)
				return `package.json still names ${name} under ${list}, and nothing here uses it any more. Take that entry out before you install.`;
			const places = uses.map(
				({ file, line }) => `${relative(this.p.root, file)}:${line}`,
			);
			const shown = places.slice(0, SHOWN_USES);
			const more = places.length - shown.length;
			if (name === CORE)
				return `package.json keeps v4's API, @expressots/compat under the name ${CORE}, for ${uses.map(({ file, line }) => `${relative(this.p.root, file)}:${line}`).join(", ")}. v5's names come from "${V5_BESIDE_V4}" until then. Once nothing there needs it, run expressots upgrade --write again: it writes "${CORE}" for both.${uses.some(({ isAppError }) => isAppError) ? " AppError of v5 is new AppError(message, status, { errorCode, details }): it has no service argument, and no statics as AppError.notFound()." : ""}`;
			return `package.json keeps ${name}, for ${listed(more > 0 ? [...shown, `${more} more`] : shown)}. Once nothing there needs it, run expressots upgrade --write again to take it out.`;
		});
	}

	/** A file whose layout upgrade cannot write: its modules wait, or all do where it is no module's. */
	private overlap(
		{ file, position }: OverlapError,
		moving: ReadonlyArray<Slice>,
	): void {
		const { p } = this;
		const { line } = file.getLineAndCharacterOfPosition(position);
		const own = moving.filter(({ node, classes }) =>
			[node, ...classes].some((one) => one.getSourceFile() === file),
		);
		for (const report of own.length > 0
			? own.map((slice) => this.reporter(slice.name, slice))
			: [this.reporter("*")])
			report(
				"blocked",
				"unknown-code",
				{ file: p.path(file), line: line + 1 },
				`Two changes meet on this line of ${p.path(file)}, so upgrade cannot write the file.`,
				FORMAT_FIRST,
			);
	}

	/** Give each error to the modules it comes from. */
	private blame(
		errors: ReadonlyArray<NewError>,
		moving: ReadonlyArray<Slice>,
		edits: ReadonlyMap<TS.SourceFile, FileEdits>,
		app: Class,
	): void {
		const main = this.reading.start?.file;
		const shown = new Map<Slice, number>();
		for (const error of errors) {
			const { file, position } = error;
			if (
				file === main ||
				(file === app.getSourceFile() &&
					app.getStart() <= position &&
					position <= app.end)
			) {
				this.typeError("*", error, false);
				continue;
			}
			for (const slice of this.owners(error, moving)) {
				slice.blocked = true;
				const count = (shown.get(slice) ?? 0) + 1;
				shown.set(slice, count);
				if (count > SHOWN_ERRORS) continue;
				// A test that only names the application is edited too.
				const isBeside = !edits.has(file) || !this.p.isSource(file);
				this.typeError(slice, error, isBeside);
			}
		}
	}

	private typeError(
		slice: Slice | "*",
		error: NewError,
		isBeside: boolean,
	): void {
		const { line } = error.file.getLineAndCharacterOfPosition(
			error.position,
		);
		const report =
			slice === "*"
				? this.reporter("*")
				: this.reporter(slice.name, slice);
		report(
			"blocked",
			"type-error",
			{ file: this.p.path(error.file), line: line + 1 },
			`${!isBeside ? "Rewritten, this does not compile" : slice === "*" ? "With the application rewritten, this no longer compiles" : `With ${slice.name} rewritten, this no longer compiles`}: TS${error.code}: ${short(error.message, 300)} In: ${short(error.line, 100)}`,
			// What does not even parse was not put together right.
			error.isSyntax
				? FORMAT_FIRST
				: error.code === 2554 && /\bnew\b/.test(error.line)
					? "v5 creates a class with no arguments, since inject() gives it what it needs. Take the class from the running application instead of calling new with its dependencies."
					: slice === "*"
						? this.applicationFix(error)
						: this.handlerFix(error),
		);
	}

	/** What to change in a handler whose parameters v5 types another way. */
	private handlerFix({ file, position }: NewError): string {
		const { p } = this;
		const { ts } = p;
		let method: TS.MethodDeclaration | undefined;
		p.walk(file, (node) => {
			if (node.pos > position || position >= node.end) return false;
			if (ts.isMethodDeclaration(node)) method = node;
			return true;
		});
		const fixes: Array<string> = [];
		const caller = method && this.castCaller(method, position);
		if (caller) fixes.push(caller);
		for (const parameter of method?.parameters ?? []) {
			const [decorator] = p.v4(
				parameter,
				"principal",
				"query",
				"headers",
				"cookies",
			);
			if (!decorator) continue;
			const { origin, args } = decorator;
			const name = parameter.name.getText();
			const type = parameter.type?.getText();
			const { checker } = p;
			if (origin.name === "principal") {
				const declared =
					parameter.type &&
					ts.isTypeReferenceNode(parameter.type) &&
					p.origin(parameter.type.typeName);
				if (!type || declared) continue;
				fixes.push(
					this.callerFix(
						type,
						checker.getTypeAtLocation(parameter),
						parameter,
						(principal) => `@principal() ${name}: ${principal}`,
					),
				);
			} else if (args.length === 0)
				fixes.push(
					origin.name === "cookies"
						? `Take each cookie by name: @cookies("sid") sid?: string.`
						: `Nothing checks that every value of ${name} is ${short(type ?? "text")}. Give it a schema: @${origin.name === "query" ? "validatedQuery" : "validatedHeaders"}(schema).`,
				);
			else if (!parameter.initializer && !parameter.questionToken)
				fixes.push(
					`A query value, a header or a cookie may be missing, and its type now says so. Give ${name} a value in the v4 code, as in @query("page") page = "1", or declare it ${name}?: string and handle undefined.`,
				);
		}
		return fixes.length > 0
			? [...new Set(fixes)].join(" ")
			: "Change the v4 code so that it also compiles as rewritten; most often a type is missing or too narrow.";
	}

	/** `context.principal as AppPrincipal`, or a variable of that type, in a guard. */
	private castCaller(
		method: TS.MethodDeclaration,
		position: number,
	): string | undefined {
		const { p } = this;
		const { ts, checker } = p;
		let found: string | undefined;
		p.walk(method, (node) => {
			if (node.pos > position || position >= node.end) return false;
			const [value, type] = ts.isAsExpression(node)
				? [node.expression, node.type]
				: ts.isVariableDeclaration(node)
					? [node.initializer, node.type]
					: [];
			if (
				value &&
				type &&
				/(^|\.)principal$/.test(p.unwrap(value).getText()) &&
				!(ts.isTypeReferenceNode(type) && p.origin(type.typeName))
			)
				found = this.callerFix(
					type.getText(),
					checker.getTypeFromTypeNode(type),
					node,
					(principal) =>
						ts.isAsExpression(node)
							? `${value.getText()} as ${principal}`
							: `${(node as TS.VariableDeclaration).name.getText()}: ${principal}`,
				);
			return true;
		});
		return found;
	}

	/** What a caller is declared as, where v5 gives no class of the project. */
	private callerFix(
		text: string,
		type: TS.Type,
		at: TS.Node,
		write: (principal: string) => string,
	): string {
		const { checker } = this.p;
		const details = type.getProperty("details");
		const account =
			details &&
			checker.typeToString(
				checker.getTypeOfSymbolAtLocation(details, at),
			);
		const isShort =
			account !== undefined && !/^(any|unknown)$|^.{60}/.test(account);
		return `v5's caller is no ${short(text)}: it has details, roles and isInRole(). Declare it ${write(`Principal<${isShort ? account : "Account"}>`)}, with Principal of "@expressots/core"${isShort ? "" : " and Account the type of its details"}.`;
	}

	/** An error that is no module's: which code to change depends on whose line it is. */
	private applicationFix({ file, position, line }: NewError): string {
		const { v5, start } = this.reading;
		if (file !== start?.file && /\bfallback\b/.test(line))
			return "Nothing is left on v4 to fall back to: take fallback out of this serve(), and App out of the imports.";
		const versions =
			"If it names serve(), fallback or createApp() itself, install @expressots/core and @expressots/micro at one version.";
		if (file === start?.file && /\bserve\(/.test(line))
			return `upgrade writes this call from what ${this.p.path(file)} gives bootstrap(). Give serve() the types it asks for there: port is a number or a string, never null. ${versions}`;
		if (
			v5 &&
			file === v5.call.getSourceFile() &&
			v5.call.getStart() <= position &&
			position < v5.call.end
		)
			return `This is the v5 application, not v4 code: correct its list or its option here. ${versions}`;
		if (this.slices.length === 0)
			return "No module is left on v4, and its class goes with this run. This line is v5 code that still needs that class or a v4 name: write it without. If only a v4 leftover uses it, delete that.";
		return "The application is the value `app` here now, and no class. Take out what needs the class: its type, its name, or `new`.";
	}

	private owners(
		{ file, position }: NewError,
		moving: ReadonlyArray<Slice>,
	): ReadonlyArray<Slice> {
		const { p } = this;
		const { ts } = p;
		const inFile = (slice: Slice, one: TS.SourceFile): boolean =>
			[slice.node, ...slice.classes].some(
				(node) => node.getSourceFile() === one,
			);
		const imported = new Set<TS.SourceFile>();
		for (const statement of file.statements) {
			if (!ts.isImportDeclaration(statement)) continue;
			const from = p.checker.getSymbolAtLocation(
				statement.moduleSpecifier,
			)?.valueDeclaration;
			if (from && ts.isSourceFile(from)) imported.add(from);
		}
		// The class or module at the error; else its file's; else those a
		// test or another file imports; else no module is safe.
		for (const owns of [
			(slice: Slice) =>
				[slice.node, ...slice.classes].some(
					(node) =>
						node.getSourceFile() === file &&
						node.pos <= position &&
						position < node.end,
				),
			(slice: Slice) => inFile(slice, file),
			(slice: Slice) => [...imported].some((one) => inFile(slice, one)),
		]) {
			const found = moving.filter(owns);
			if (found.length > 0) return found;
		}
		return moving;
	}

	/** A module that could move, held back by one that stays. */
	private wait(
		slice: Slice,
		other: Slice,
		rule: "shared-class" | "shadowed-route",
		at: TS.Node,
		message: string,
	): void {
		this.reporter(slice.name, slice)(
			"blocked",
			rule,
			at,
			message,
			other.blocked
				? `Clear the findings of ${other.name} first.`
				: `Upgrade both: expressots upgrade ${[...this.slices]
						.filter((one) => one.selected || one === other)
						.map(({ name }) => name)
						.join(" ")}.`,
		);
		if (other.blocked)
			this.findings[this.findings.length - 1].waitsFor = other.name;
	}

	/** v4's class stays with the modules that do, and its authenticator with it. */
	private sharesWithApp(slice: Slice): boolean {
		const { p } = this;
		const shared = [...slice.classes].filter((node) =>
			this.appClasses.has(node),
		);
		const provider = this.reading?.authProvider;
		if (!this.slices.some(stays) || shared.length === 0 || !provider)
			return false;
		// A copy made for the authenticator, listed as other classes are.
		const own = shared.filter(
			(node) =>
				slice.listed.has(node) &&
				!this.slices.some(({ classes }) =>
					[...classes].some(
						(one) =>
							!this.appClasses.has(one) &&
							this.classes.related(one).includes(node),
					),
				),
		);
		if (own.length > 0) {
			const names = listed(own.map((node) => p.name(node)));
			const isOne = own.length === 1;
			this.reporter(slice.name, slice)(
				"blocked",
				"shared-class",
				own[0],
				`${slice.name} lists ${names}, and only ${p.name(provider)}, v4's authenticator, uses ${isOne ? "it" : "them"}. ${isOne ? "It stays" : "They stay"} on v4 with ${p.name(provider)}, and the module cannot take ${isOne ? "it" : "them"} along.`,
				`Take ${names} out of the list of ${slice.name}: v4 finds a class marked @provide() by its import.`,
			);
			return true;
		}
		const names = listed(shared.map((node) => p.name(node)));
		const users = [...this.appClasses].filter(
			(node) =>
				!shared.includes(node) &&
				this.classes.related(node).some((one) => shared.includes(one)),
		);
		const isOne = shared.length === 1;
		this.reporter(slice.name, slice)(
			"blocked",
			"shared-class",
			shared[0],
			`${slice.name} shares ${names} with ${p.name(provider)}, v4's authenticator, which stays as long as a module does. Each version would make its own.`,
			`Write ${names} once more under ${isOne ? "another name" : "other names"}, with @provide() of that name, and use the ${isOne ? "copy" : "copies"} in ${listed((users.length > 0 ? users : [provider]).map((node) => p.name(node)))}. List ${isOne ? "it" : "them"} in no module: v4 finds ${isOne ? "it by its import" : "them by their imports"}. Not if ${names} ${isOne ? "keeps" : "keep"} data both versions must see, such as revoked tokens: then clear every other finding, and all modules move at once.`,
		);
		return true;
	}

	private shares(slice: Slice, other: Slice): boolean {
		const shared = [...slice.classes].filter((node) =>
			other.classes.has(node),
		);
		if (shared.length === 0) return false;
		const names = shared.map((node) => this.p.name(node));
		this.wait(
			slice,
			other,
			"shared-class",
			shared[0],
			`${slice.name} shares ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} with ${other.name}, which stays on v4. Each version would make its own.`,
		);
		return true;
	}

	private hides(slice: Slice, other: Slice): boolean {
		let found = false;
		for (const route of slice.routes) {
			const both = other.routes.filter(
				(one) =>
					sameMethod(route.method, one.method) &&
					overlaps(route.path, one.path),
			);
			const hidden =
				both.find((one) => covers(route.path, one.path)) ?? both[0];
			if (!hidden) continue;
			found = true;
			this.wait(
				slice,
				other,
				"shadowed-route",
				route.node,
				covers(route.path, hidden.path)
					? `${route.method} ${route.path} would also catch ${hidden.method} ${hidden.path} of ${other.name}, still on v4: v5 answers first.`
					: `${hidden.method} ${hidden.path} of ${other.name}, still on v4, catches some of the requests of ${route.method} ${route.path} if v4 imports it first. v5 would always answer them.`,
			);
		}
		return found;
	}

	/**
	 * Routes that move and share requests. v4 asks the controller it loaded
	 * last, v5 the one listed first; where that is another one, a guarded
	 * route could hide behind a public one, or the other way round.
	 */
	private swaps(moving: ReadonlyArray<Slice>): void {
		const { p } = this;
		// As `createApp()` has them: by the lists.
		const routes = moving.flatMap((slice) =>
			[...slice.listed].flatMap((owner) =>
				slice.routes
					.filter((route) => route.owner === owner)
					.map((route) => ({ route, slice })),
			),
		);
		const say = ({ method, path, handler }: Served): string =>
			`${method} ${path} (${handler})`;
		const found: Array<() => void> = [];
		/** The modules, or controllers, one of which has to come first. */
		const before = new Map<unknown, Set<unknown>>();
		const swapped: Array<{
			slice: Slice;
			other: Slice;
			now: Route;
			then: Route;
		}> = [];
		routes.forEach(({ route, slice }, index) => {
			const taken = this.served.find(
				(one) => one.method === route.method && hides(one, route),
			);
			if (taken !== undefined)
				found.push(() =>
					this.reporter(slice.name, slice)(
						"blocked",
						"shadowed-route",
						route.node,
						answering(taken) === answering(route)
							? `${say(route)} answers the same requests as ${say(taken)}, on v5 already, and createApp() refuses to start with both (EXP1009).`
							: `${say(taken)}, on v5 already, takes every request for ${say(route)}, and createApp() refuses to start with a route nothing can reach (EXP1009).`,
						"v5 answers them already, so this one is never reached: delete it, or give it another path.",
					),
				);
			for (const next of routes.slice(index + 1)) {
				const other = next.route;
				if (
					route.method !== other.method ||
					!overlaps(route.path, other.path)
				)
					continue;
				const isOne = route.owner === other.owner;
				const isLater = isOne
					? false
					: (this.loadOrder ??= new LoadOrder(p)).isFirst(
							other.owner,
							route.owner,
						);
				/** As v4 has them. */
				const [wins, never] = isLater ? [other, route] : [route, other];
				if (answering(route) === answering(other)) {
					found.push(() =>
						this.reporter(slice.name, slice)(
							"blocked",
							"shadowed-route",
							never.node,
							`${say(route)} and ${say(other)} answer the same requests, and createApp() refuses to start with both (EXP1009).${isLater === undefined ? "" : ` v4 gives them all to ${wins.handler}.`}`,
							isLater === undefined
								? "See which of them answers in v4. Delete the other, or give it another path."
								: `Delete ${never.handler}, which v4 never reaches, or give it another path.`,
						),
					);
				} else if (isLater === undefined)
					found.push(() =>
						this.reporter(slice.name, slice)(
							"blocked",
							"shadowed-route",
							route.node,
							`${say(route)} and ${say(other)} share requests. v5 gives them to ${route.handler}, listed first; v4 to the one whose file is loaded last, and upgrade cannot tell which that is.`,
							"Put both methods in one controller, the one that answers in v4 first: v4 and v5 both take the first there. Or give one another path.",
						),
					);
				else if (covers(wins.path, never.path)) {
					const its = never === route ? slice : next.slice;
					found.push(() =>
						this.reporter(its.name, its)(
							"blocked",
							"shadowed-route",
							never.node,
							`${say(wins)} takes every request for ${say(never)}: v4 never reaches ${never.handler}, and createApp() refuses to start with a route nothing can reach (EXP1009).`,
							`Delete ${never.handler}: it never answered on v4. If it should answer, ${
								isOne
									? "write it first"
									: "put both methods in one controller, this one first"
							}, and look at its guards: callers reach it for the first time.`,
						),
					);
				} else {
					const [first, second] =
						slice === next.slice
							? [other.owner, route.owner]
							: [next.slice, slice];
					const pair = isLater ? [first, second] : [second, first];
					if (!isOne)
						before.set(
							pair[0],
							(before.get(pair[0]) ?? new Set()).add(pair[1]),
						);
					if (isLater)
						swapped.push({
							slice,
							other: next.slice,
							now: route,
							then: other,
						});
				}
			}
		});
		for (const { slice, other, now, then } of swapped)
			found.push(() => {
				const [winner, loser] = [then, now].map(({ owner }) =>
					p.name(owner),
				);
				const isBoth =
					slice !== other && before.get(slice)?.has(other) === true;
				this.reporter(slice.name, slice)(
					"blocked",
					"shadowed-route",
					now.node,
					`${say(now)} and ${say(then)}${slice === other ? "" : ` of ${other.name}`} share requests. v4 gives them to ${then.handler}, whose controller it loads last; v5 would give them to ${now.handler}, listed first.`,
					`${
						slice === other
							? `List ${winner} before ${loser} in ${slice.name}`
							: isBoth
								? `List both controllers in one module, ${winner} before ${loser}`
								: `List ${other.name} before ${slice.name} in configContainer()`
					}, and leave the imports as they are: v4 goes by those, so its answers stay, and v5 goes by the list. Or give one route another path.`,
				);
			});
		for (const report of found) report();
	}

	/** What the modules on v5 already serve, as far as decorators say it. */
	private servedRoutes(): Array<Served> {
		const { p } = this;
		const { ts } = p;
		const { v5, prefix } = this.reading;
		const found: Array<Served> = [];
		const visit = (node: TS.Expression): void => {
			const value = p.valueOf(
				ts.isSpreadElement(node) ? node.expression : node,
			);
			if (ts.isArrayLiteralExpression(value))
				return value.elements.forEach(visit);
			if (ts.isCallExpression(value))
				return value.arguments.forEach(visit);
			const owner = p.classOf(value);
			if (!owner) return;
			const own = (target: TS.Node) =>
				p
					.decorators(target)
					.filter(({ origin }) => origin.api === "v5");
			const [controller] = own(owner).filter(
				({ origin }) => origin.name === "controller",
			);
			const base = controller && p.literal(controller.args[0]);
			if (typeof base !== "string") return;
			for (const member of owner.members)
				for (const { origin, args } of own(member)) {
					const path = p.literal(args[0]);
					if (typeof path !== "string") continue;
					const route = {
						method: origin.name,
						path: joinPath(prefix, base, path),
					};
					found.push({
						...route,
						handler: `${p.name(owner)}.${member.name?.getText()}`,
					});
				}
		};
		if (v5) visit(v5.modules);
		return found;
	}

	/**
	 * The guard's question for a caller, where a route that moves depends on
	 * it and `isAuthenticated()` only looks at who the caller is. Where it
	 * asks more, `principalRules()` says what to do.
	 */
	private plainCaller(moving: ReadonlyArray<Slice>): boolean {
		if (
			!this.reading.authProvider ||
			!moving.some(({ routes }) =>
				routes.some(({ asksCaller }) => asksCaller),
			)
		)
			return false;
		const { found, rules } = authRules(this.p);
		return found > 0 && rules.length === 0;
	}

	/**
	 * What v4's `isAuthenticated()` and `isInRole()` ask besides who the
	 * caller is and the list of roles, where a route that moves depends on
	 * it. v5 calls neither.
	 */
	private principalRules(
		moving: ReadonlyArray<Slice>,
	): Array<{ node: TS.Node; message: string; fix: string }> {
		const { p } = this;
		const { authProvider } = this.reading;
		if (!authProvider) return [];
		const routes = moving.flatMap(({ routes }) => routes);
		const said = (
			name: string,
			plain: string,
			{ found, rules }: PrincipalRules,
			decided: ReadonlyArray<Route>,
			v5: string,
			fix: string,
		) => {
			if (decided.length === 0 || (found > 0 && rules.length === 0))
				return [];
			const [rule, ...more] = rules;
			const others = more
				.map(({ node }) => ` and the one at ${this.at(node)}`)
				.join("");
			return [
				{
					node: rule?.node ?? authProvider,
					message: `${
						rule
							? `v4's guards ask ${name}(), which is more than ${plain}: \`${short(rule.code, 160)}\`${others}.`
							: `v4's guards ask ${name}() of what ${p.name(authProvider)}.getUser() returns, and upgrade does not find its code.`
					} v5 never calls it: ${v5} It decides who gets into ${shownRoutes(decided)}.`,
					fix,
				},
			];
		};
		return [
			...said(
				"isAuthenticated",
				"a look at who the caller is",
				authRules(p),
				routes.filter(({ asksCaller }) => asksCaller),
				"requireAuth() lets in every caller your Authenticator returns.",
				"Ask the same in authenticate(), and return undefined for a caller isAuthenticated() refuses. One returned with no roles is still signed in.",
			),
			...said(
				"isInRole",
				"a look in the list of roles",
				roleRules(p),
				routes.filter(({ asksRole }) => asksRole),
				"requireRoles() compares the roles your Authenticator returns.",
				`Put the same rule in authenticate(): of the roles that v4's routes ask for, return those isInRole() says yes to, and no others. ${ADMIN_ROLE} A caller with none is still signed in, so for one who must not get in at all, as a suspended one, return undefined.`,
			),
		];
	}

	// ── Files next to the sources ──────────────────────────────────────

	private projectFiles(app: Class): void {
		const { p } = this;
		const { ts } = p;
		const isMixed =
			!this.isWhole && (this.edits.size > 0 || !!this.reading.v5);
		if (isMixed && this.slices.length > 0) this.mixedState(app);
		this.openings();
		this.envOrder();
		this.refusedEverywhere();
		this.tests(app, isMixed);
		const agents = join(p.root, "AGENTS.md");
		if (existsSync(agents)) {
			const lines = readFileSync(agents, "utf8").split("\n");
			const line = lines.findIndex((one) =>
				/AppExpress|@expressots\/adapter-express/.test(one),
			);
			if (line >= 0)
				this.findings.push({
					level: "changed",
					rule: "agents-file",
					file: "AGENTS.md",
					line: line + 1,
					message: "AGENTS.md teaches v4.",
					fix: "After the upgrade, take AGENTS.md and docs/agents.md, which it names, from the v5 template, and correct the paths that your project does not have: https://github.com/expressots/expressots/tree/main/templates/starter",
				});
		}
		const { authProvider } = this.reading;
		if (this.isWhole && authProvider)
			this.reporter(undefined)(
				"changed",
				"auth-provider",
				authProvider,
				`${p.name(authProvider)} is v4's authenticator. Nothing uses it in v5, and it stays as it is.${this.authenticatorClass ? "" : " No route has a guard, so the application starts without one."}`,
				`${this.authenticatorClass ? "" : "Before the first route that needs a caller, write a class that implements Authenticator and give it to createApp() as authenticate. "}Delete the class after the upgrade, with what only it used, and keep the types others import from its file. Then run upgrade --write once more: it takes what only v4 needed out of package.json and tsconfig.json.`,
			);
	}

	/** v5 does not ask the `Authenticator` on a public route, and v4's `getUser()` could refuse a caller there. */
	private refusedEverywhere(): void {
		const { p, classes } = this;
		const { authProvider, openings } = this.reading;
		const getUser = authProvider && classes.method(authProvider, "getUser");
		const refusal = getUser && refusesItself(p, getUser);
		if (!refusal) return;
		const moving = this.slices.filter((slice) => !stays(slice));
		const shown =
			moving.length > 0
				? moving
				: this.slices.filter(({ selected }) => selected);
		const closed = new Set(
			openings
				.filter(({ isAuth }) => isAuth)
				.flatMap((opening) => this.behind(opening, shown)),
		);
		const open = shown
			.flatMap(({ routes }) => routes)
			.filter((route) => route.isOpen && !closed.has(route));
		if (open.length === 0) return;
		this.reporter("*")(
			"changed",
			"auth-provider",
			refusal.node,
			`${p.name(authProvider)}.getUser() ${refusal.how}: \`${short(refusal.node.getText(), 100)}\`. v4 calls it on every route, so it refuses that caller on open ones too. v5 does not call authenticate() on a route with public: true, so the caller gets into ${shownRoutes(open)}.`,
			`In authenticate(), return undefined for that caller. If they must stay out of the open routes too, refuse them there, in the middleware of each: { public: true, middleware: [refuse] }, with const refuse: Middleware = (request, ctx, next) => isRefused(request) ? new Response(null, { status: 401, headers: { "www-authenticate": "Bearer", "cache-control": "no-store" } }) : next(), and Middleware of "@expressots/micro". For every route at once, name it in the middleware of createApp(), and leave the path out of what it asks. ${ANY_CASE}`,
		);
	}

	/** What finds other variables, once `main.ts` loads `.env` before the application. */
	private envOrder(): void {
		const { p } = this;
		const { start } = this.reading;
		if (!start?.env || this.slices.length === 0) return;
		this.loadOrder ??= new LoadOrder(p);
		const routes = this.slices.flatMap(({ routes }) => routes);
		for (const node of readsOnLoad(p, this.loadOrder.files, start.env)) {
			const reached = routes.filter(
				({ runs }) => runs && reaches(p, runs, node),
			);
			this.reporter(undefined)(
				"changed",
				"env-order",
				node,
				`This reads process.env while its file is loaded. v4 loads the files before loadEnvSync(), so it saw the shell's variables alone; v5 loads .env first, and it will see those of .env too.${reached.length > 0 ? ` The code of these routes, or a guard of theirs, uses it: ${shownRoutes(reached)}.` : ""}`,
				"Look up what .env says for it. If v4's value is the right one, above all where it keeps callers out, take the variable out of .env or write the value in the code.",
			);
		}
	}

	/** Tests start one of the two, and what they set for it may come too late. */
	private tests(app: Class, isMixed: boolean): void {
		const { p } = this;
		const { ts } = p;
		const { v5 } = this.reading;
		const report = this.reporter(undefined);
		const passed: Array<{ node: TS.Node; value: TS.Expression }> = [];
		for (const file of p.files) {
			let call: TS.Node | undefined;
			p.walk(file, (node) => {
				if (p.v4Call(node) !== "createTestApp") return;
				const [tested, given] = (node as TS.CallExpression).arguments;
				if (
					!v5 ||
					!tested ||
					p.declarationOf(tested) !== v5.call.parent
				)
					call ??= node;
				const options = given && p.valueOf(given);
				if (options && ts.isObjectLiteralExpression(options))
					for (const one of options.properties)
						if (one.name?.getText() === "env")
							passed.push({
								node,
								value: ts.isPropertyAssignment(one)
									? one.initializer
									: (one.name as TS.Identifier),
							});
			});
			if (call)
				report(
					"changed",
					"v4-test",
					call,
					isMixed
						? `This test starts v4's half alone with createTestApp(${p.name(app)}), where the routes of the modules on v5 answer 404.`
						: `This test starts the v4 application with createTestApp(${p.name(app)}). When the application moves it gets the value \`app\`, and its assertions stay.`,
					isMixed
						? `Give the tests of those routes the value \`app\` of the same file: createTestApp(app). One that asks routes of both starts both, and uses fetch: serve(app, { port: 0, fallback: await new ${p.name(app)}().getRequestListener() }) of "@expressots/micro/node". The last run of upgrade blocks until you take fallback and ${p.name(app)} out of that test.`
						: "Run it after the upgrade: an assertion on an answer this report says will differ needs the new one, and providers are replaced with createTestApp(app, { mockProviders }). Core 5 has no setupExpressoTSMatchers(), and testApp has only request, app, baseUrl and cleanup(). It listens on no port: write await app.handler(new Request(`http://localhost${path}`, init)) for fetch(testApp.baseUrl + path, init). Where a test uses more, package.json keeps @expressots/compat for it: write .expectStatus(200) on testApp.request for toHaveStatus(200), and afterAll(() => testApp.cleanup()) for autoCleanup.",
				);
		}
		if (passed.length > 0) this.testEnv(passed);
	}

	/** `createTestApp()` sets `env` once it is called, and `app.ts` builds the v5 application before, on import. */
	private testEnv(
		passed: ReadonlyArray<{ node: TS.Node; value: TS.Expression }>,
	): void {
		const { p } = this;
		const { ts } = p;
		const config = this.ownFiles.jest();
		const variables = new Map<string, string>();
		let isRead = true;
		for (const { value } of passed) {
			const env = p.valueOf(value);
			if (!ts.isObjectLiteralExpression(env)) {
				isRead = false;
				continue;
			}
			for (const one of env.properties) {
				const name = one.name?.getText();
				if (!name) isRead = false;
				else if (!variables.has(name))
					variables.set(
						name,
						ts.isPropertyAssignment(one) &&
							ts.isStringLiteralLike(one.initializer)
							? one.initializer.getText()
							: '"…"',
					);
			}
		}
		// Jest sets it before any test. The project's setup may set others.
		for (const name of [...variables.keys()]) {
			const plain = name.replace(/^["']|["']$/g, "");
			const isWord = new RegExp(
				`(?<![\\w$])${plain.replace(/\W/g, "\\$&")}(?![\\w$])`,
			);
			if (
				plain === "NODE_ENV" ||
				isWord.test(config.code ?? "") ||
				config.setup.some(({ text }) => isWord.test(text))
			)
				variables.delete(name);
		}
		if (isRead && variables.size === 0) return;
		const [{ node }] = passed;
		const folder = dirname(p.path(node.getSourceFile())).split("/")[0];
		const file = join(folder, "setup-env.ts");
		const lines = [...variables].map(([name, text]) => `${name}: ${text}`);
		if (!isRead) lines.push("…");
		const line = `Object.assign(process.env, { ${lines.join(", ")} });`;
		const [own] = config.setup;
		const entry = `"${config.path(file)}"`;
		this.reporter(undefined)(
			"changed",
			"v4-test",
			node,
			`Tests pass \`env\` to createTestApp(), which sets it when called. Once a module has moved, app.ts builds the v5 application when it is imported, before that: a provider that needs ${variables.size > 0 ? [...variables.keys()].join(", ") : "one of them"} then stops the test from loading.`,
			`Set it before the import. ${
				config.code !== undefined
					? `Write at the top of ${config.file}, below its imports: ${[...variables].map(([name, text]) => `process.env${/^\w+$/.test(name) ? `.${name}` : `[${name}]`} = ${text};`).join(" ")}${isRead ? "" : " …"}`
					: own
						? `Add to ${own.file}, which ${config.file} runs before each test file: ${line}`
						: `Write ${file}: ${line} and add ${
								config.setting
									? `${entry} to the list ${config.setting} that ${config.file} has.`
									: `to ${config.file}: ${config.isJson ? '"setupFiles"' : "setupFiles"}: [${entry}].`
							}`
			} The tests keep their env.${lines.some((one) => one.includes("…")) ? " A value a test makes itself, as a random secret, make there, and let the test read it from process.env." : ""}`,
		);
	}

	/** Whether the v5 application asks for a caller where a route says nothing. */
	private get isClosed(): boolean {
		const { v5 } = this.reading;
		const guards = v5?.options?.properties.find(
			(one) => one.name?.getText() === "guards",
		);
		return v5
			? /\brequire(Auth|Roles)\b/.test(guards?.getText() ?? "")
			: this.authenticates;
	}

	/** The routes nothing but a middleware that looks like authentication kept closed. */
	private opened(moving: ReadonlyArray<Slice>): Array<string> {
		const routes = this.reading.openings
			.filter(({ isAuth }) => isAuth)
			.flatMap((opening) => this.behind(opening, moving))
			.filter(({ isOpen }) => isOpen);
		return [...new Set(routes)].map(
			({ method, path }) => `${method} ${path}`,
		);
	}

	/** The routes that move and ask for a caller in v5: by a guard, or in the place of a middleware. */
	private closedBy(moving: ReadonlyArray<Slice>): Array<Route> {
		const behind = new Set(
			this.reading.openings
				.filter(({ isAuth }) => isAuth)
				.flatMap((opening) => this.behind(opening, moving)),
		);
		return moving
			.flatMap(({ routes }) => routes)
			.filter((route) => !route.isOpen || behind.has(route));
	}

	/** The routes that move and that this middleware ran before. */
	private behind(
		{ path }: Opening,
		moving: ReadonlyArray<Slice>,
	): Array<Route> {
		const { prefix } = this.reading;
		// A path that repeats the prefix is mounted as written too.
		const at = path
			? [
					joinPath(prefix, path),
					...(startsWithPath(path, prefix) ? [path] : []),
				]
			: ["/"];
		return moving
			.flatMap(({ routes }) => routes)
			.filter((route) =>
				// Express answers a path and all below it.
				at.some(
					(one) =>
						overlaps(one, route.path) ||
						overlaps(joinPath(one, "*rest"), route.path),
				),
			);
	}

	/**
	 * What `--without` accepted losing, said again with every route it ran
	 * before. Routes that only a middleware like authentication kept closed
	 * do not get here without something in its place: see `authenticator()`.
	 */
	private openings(): void {
		const { openings, authProvider } = this.reading;
		const { isClosed } = this;
		const moving =
			this.edits.size > 0
				? this.slices.filter((slice) => !stays(slice))
				: [];
		const report = this.reporter("*");
		// requireAuth() stands in for the middleware there: not open to anyone.
		const behindAuth = new Set(
			openings
				.filter(({ isAuth }) => isAuth)
				.flatMap((opening) => this.behind(opening, moving)),
		);
		const signsIn = new Set(
			openings
				.filter(({ isAuth, isGate }) => isAuth && !isGate)
				.map(({ name }) => name),
		);
		if (authProvider && signsIn.size > 0)
			signsIn.add(this.p.name(authProvider));
		for (const opening of openings) {
			const { isAuth, isGate, node, shown, path } = opening;
			const routes = this.behind(opening, moving);
			const open = routes.filter(
				(route) =>
					route.isOpen &&
					(isAuth || !isClosed || !behindAuth.has(route)),
			);
			const guarded = routes.filter(({ isOpen }) => !isOpen);
			if (!isAuth) {
				if (routes.length === 0 || opening.byHand) {
					report(
						"changed",
						"middleware-dropped",
						node,
						`This goes: ${shown}. ${routes.length > 0 ? `These routes lose it: ${shownRoutes(routes)}.` : "No route that moves was behind it."}`,
						opening.byHand
							? `If you need it, ${byHand([opening])}.`
							: "Nothing to do for the modules that move now.",
					);
					continue;
				}
				// Without a path every route loses it: only what is open is worth a list.
				report(
					"changed",
					"middleware-dropped",
					node,
					[
						`This goes: ${shown}. v5 does not run it, and upgrade does not see whether it kept callers out.`,
						path === undefined
							? "Every route that moves loses it."
							: `These routes lose it: ${shownRoutes(routes)}.`,
						open.length > 0 &&
							`Open to anyone in v5${this.authenticates ? ", with public: true" : ""}: ${path !== undefined && open.length === routes.length ? "all of them" : shownRoutes(open)}.`,
					]
						.filter(Boolean)
						.join(" "),
					`If it refused anyone, or changed what a handler reads, as a header it deletes or a tenant it sets, do that before you deploy ${REFUSE_FIRST}. v5 hands the handler the request as the client sent it.`,
				);
				continue;
			}
			const lost = `This goes: ${shown}. ${isGate ? whyAuth([opening]) : "It looks like authentication"}, and v5 does not run it.`;
			const own =
				guarded.length > 0 &&
				`These keep the guards they have, and lose what else it checked: ${shownRoutes(guarded)}.`;
			// What nothing else keeps closed is blocked: see `authenticator()`.
			const waiting = this.behind(
				opening,
				this.slices.filter(stays),
			).filter(({ isOpen }) => isOpen);
			if (!this.authenticatorClass && !this.reading.v5) {
				report(
					"changed",
					"middleware-dropped",
					node,
					[
						lost,
						waiting.length > 0 &&
							`These routes stay on v4, where it still runs: ${shownRoutes(waiting)}.`,
					]
						.filter(Boolean)
						.join(" "),
					"Nothing opens: write the class that the auth-provider finding asks for, and these move too.",
				);
				continue;
			}
			if (!isClosed) {
				report(
					"changed",
					"middleware-dropped",
					node,
					[
						lost,
						own ||
							"Every route already in createApp() without a guard of its own is open to anyone.",
					].join(" "),
					'Close them before you deploy: write a class that implements Authenticator, and give createApp() authenticate and guards: [requireAuth()], all of "@expressots/core/next". Then only a route with public: true is open.',
				);
				continue;
			}
			report(
				"changed",
				"middleware-dropped",
				node,
				[
					`${lost} requireAuth() of createApp() refuses anonymous callers in its place${open.length > 0 ? `, on these routes too: ${shownRoutes(open)}` : ""}.`,
					own,
				]
					.filter(Boolean)
					.join(" "),
				`${isGate ? `What it refuses besides, refuse ${REFUSE_FIRST}. ${ANY_CASE} ` : ""}Check that your Authenticator knows the callers this middleware let through, and no others. Write public: true on a route that is for everyone, as a sign-in.`,
			);
		}
		if (signsIn.size > 1) this.furtherCallers([...signsIn], moving);
		if (!this.authenticatorClass) return;
		if (this.plainCaller(moving))
			report(
				"changed",
				"auth-provider",
				this.authenticatorClass,
				`v4 refused whom isAuthenticated() refused. v5 lets in every caller ${this.p.name(this.authenticatorClass)} returns.`,
				NO_CALLER,
			);
		for (const { node, message, fix } of this.principalRules(moving))
			report("changed", "auth-provider", node, message, fix);
	}

	/**
	 * v4 signs callers in in more than one way, each on some of the routes,
	 * and v5 in one: every route that a further kind of caller gets into.
	 * Modules written by hand look no different from those an earlier run
	 * moved, so all that `createApp()` has are named each time.
	 */
	private furtherCallers(
		kinds: ReadonlyArray<string>,
		moving: ReadonlyArray<Slice>,
	): void {
		const { openings, prefix, v5 } = this.reading;
		// Nothing asks for a caller in v5 yet: nothing moves that has to.
		if (!this.authenticatorClass && !v5) return;
		const [first] = openings.filter(
			({ isAuth, isGate }) => isAuth && !isGate,
		);
		const { isClosed } = this;
		// Without guards in createApp() the others are open to anyone, as is said above.
		const routes = this.closedBy(moving).filter(
			({ isOpen }) => isClosed || !isOpen,
		);
		const guards = v5?.options?.properties.filter(
			({ name }) => !name || name.getText() === "guards",
		);
		const there = v5
			? closedV5Routes(this.p, v5.modules, {
					prefix,
					isGuarded: isClosed || (guards?.length ?? 0) > 0,
					asksRole:
						guards?.some((one) =>
							/\brequireRoles\b/.test(one.getText()),
						) ?? false,
				})
			: { closed: [], unread: [] };
		const byHand = this.closedBy(
			this.slices.filter(
				(slice) =>
					stays(slice) &&
					this.findings.some(
						({ module, fix }) =>
							module === slice.name && fix.startsWith(OWN_MODULE),
					),
			),
		);
		const named = [
			...(routes.length > 0 ? [shownRoutes(routes)] : []),
			...there.closed,
		];
		if (named.length + there.unread.length + byHand.length === 0) return;
		this.reporter("*")(
			"changed",
			"middleware-dropped",
			first.node,
			[
				`v4 signs callers in with ${kinds.join(", ")}, each on routes of its own. v5 has one Authenticator, so a caller of any kind it knows gets in where v4 asked for another${named.length > 0 ? `: ${named.join(", ")}` : ""}.`,
				byHand.length > 0 &&
					`Still on v4, and the same once you write them for v5: ${shownRoutes(byHand)}.`,
				there.unread.length > 0 &&
					`In createApp() too, but upgrade cannot read: ${there.unread.join("; ")}.`,
			]
				.filter(Boolean)
				.join(" "),
			[
				"If they are one kind of caller, nothing to do. Else do not deploy before each kind has its role: return one from authenticate() for each, and put requireRoles() on the routes that are for one.",
				ADMIN_ROLE,
				there.unread.length > 0 &&
					"Where upgrade cannot read, look yourself: which path it is, whether it says public: true, and which role its guards ask for.",
			]
				.filter(Boolean)
				.join(" "),
		);
	}

	/** What a project on both versions has to know. Once it is, only what still holds. */
	private mixedState(app: Class): void {
		const name = this.p.name(app);
		const { middleware, v5 } = this.reading;
		this.reporter("*")(
			"changed",
			"mixed-state",
			app,
			[
				`${name} keeps ${this.staying()} on v4, behind the v5 application: one port, and serve() stops both.`,
				`expressots check and inspect cover both halves; openapi and Studio cover the v5 routes, not those of ${name}.`,
				!v5 && "v4's start banner goes.",
				"OPTIONS on a path of a v5 route names the methods v5 has there.",
				middleware.has("cors") &&
					"cors() answers the browser's preflight for v4's routes too, with the options it has in createApp().",
				middleware.size > 0 &&
					"What this report says of middleware is about the routes that move; v4's keep theirs.",
			]
				.filter(Boolean)
				.join(" "),
			"Run upgrade --write again as modules become ready. The last run takes the v4 half away.",
		);
	}

	/** A decorator that needs TypeScript's legacy settings: another library's, or v4's on a class that stays. */
	private foreignDecorator(
		moves: (node: Class) => boolean = () => false,
	): { owner: Class; node: TS.Decorator } | undefined {
		const { p } = this;
		const { ts } = p;
		let found: { owner: Class; node: TS.Decorator } | undefined;
		for (const file of p.files)
			p.walk(file, (node) => {
				if (found) return false;
				if (!ts.isClassDeclaration(node)) return;
				const parameters = node.members.flatMap((member) =>
					ts.isMethodDeclaration(member) ||
					ts.isConstructorDeclaration(member)
						? [...member.parameters]
						: [],
				);
				for (const target of [node, ...node.members, ...parameters])
					for (const decorator of p.allDecorators(target)) {
						const api = p
							.decorators(target)
							.find((one) => one.node === decorator)?.origin.api;
						if (api !== "v5" && !(api === "v4" && moves(node)))
							found ??= { owner: node, node: decorator };
					}
			});
		return found;
	}

	private legacyFinding(needs: { owner: Class; node: TS.Decorator }): void {
		const { p } = this;
		const isV4 = p
			.decorators(needs.owner)
			.some((one) => one.node === needs.node && one.origin.api === "v4");
		this.reporter(undefined)(
			"changed",
			"legacy-decorators",
			needs.node,
			`${p.name(needs.owner)} uses ${short(needs.node.getText())} of ${isV4 ? "v4" : "another library"}, so experimentalDecorators and emitDecoratorMetadata stay in tsconfig.json.`,
			"Nothing to do: v5's decorators work with both settings.",
		);
	}

	// ── The report ─────────────────────────────────────────────────────

	private report(done: ReadonlyArray<ModuleReport>): UpgradeReport {
		const { p } = this;
		const chosen = this.slices.filter((slice) => slice.selected);
		const modules: Array<ModuleReport> = chosen.map((slice) => {
			const files = [
				...new Set(
					[slice.node, ...slice.classes].map((node) =>
						node.getSourceFile(),
					),
				),
			];
			const paths = (some: ReadonlyArray<TS.SourceFile>) =>
				some.map((file) => p.path(file)).sort();
			const blocked = slice.blocked || this.appBlocked;
			const left = blocked
				? []
				: files.filter((file) => this.unfinished.has(file));
			return {
				name: slice.name,
				status: blocked ? "blocked" : "ready",
				files: paths(files),
				...(left.length > 0 ? { unfinished: paths(left) } : {}),
			};
		});
		modules.push(
			...done.filter(
				({ name }) =>
					this.options.modules.length === 0 ||
					this.options.modules.includes(name),
			),
		);
		if (this.slices.length > 0) this.customScopes();
		const names = new Set(["*", ...chosen.map(({ name }) => name)]);
		const findings = this.findings
			.filter(({ module }) => module === undefined || names.has(module))
			.sort(
				(a, b) =>
					a.level.localeCompare(b.level) ||
					// Its step decides what stands in the lines of others.
					Number(b.rule === "trust-proxy") -
						Number(a.rule === "trust-proxy") ||
					a.file.localeCompare(b.file) ||
					a.line - b.line ||
					a.rule.localeCompare(b.rule),
			);
		// What a held run would write is not there to follow.
		const isPure =
			this.ownFiles.isPure &&
			(this.isWhole || this.slices.length === 0) &&
			!findings.some(({ level }) => level === "blocked");
		const edited = new Map([...this.edits, ...this.fileEdits]);
		const last = isPure
			? this.ownFiles.alone(edited)
			: new Map<TS.SourceFile, FileEdits>();
		if (isPure)
			for (const one of findings) {
				one.message = alone(one.message);
				one.fix = alone(one.fix);
			}
		const changed = [...new Map([...edited, ...last])]
			.map(([file, edits]) => ({
				path: p.path(file),
				text: file.text,
				hunks: edits.hunks(),
			}))
			.sort((a, b) => a.path.localeCompare(b.path));
		const joined = (lines: ReadonlyArray<string>): string =>
			lines.join("").replace(/\r?\n$/, "");
		const ok = !findings.some(({ level }) => level === "blocked");
		const created = [...this.created].map(([file, text]) => ({
			path: relative(p.root, file),
			text: isPure ? alone(text) : text,
		}));
		// What concerns no module, or all of them, holds back every file.
		const isHeld = this.findings.some(
			({ level, module }) =>
				level === "blocked" && (module === undefined || module === "*"),
		);
		const plan =
			!isHeld && changed.length > 0
				? this.writePlan(changed, last)
				: undefined;
		const notes = this.notes();
		if (plan && isPure && this.teachesBeside())
			notes.push(
				`AGENTS.md names "${V5_BESIDE_V4}". That still works; the one name now is "${CORE}", so correct it there.`,
			);
		return {
			json: {
				version: 1,
				mode: this.options.write ? "write" : "dry-run",
				ok,
				modules,
				findings,
				...(findings.length > 0 && { docs: RULES_PAGE }),
				...(notes.length > 0 && { notes }),
				changes: [
					...changed.map(({ path, hunks }) => ({
						file: path,
						edits: hunks.map((hunk) => ({
							line: hunk.line,
							old: joined(hunk.old),
							new: joined(hunk.new),
						})),
					})),
					...created.map(({ path, text }) => ({
						file: path,
						created: true as const,
						edits: [{ line: 1, old: "", new: joined([text]) }],
					})),
				],
				...(this.options.write && { written: [] }),
				next: plan
					? [`${this.command()} --write`]
					: ok
						? []
						: [this.command()],
			},
			routes: new Map(
				chosen.map((slice) => [slice.name, slice.routes.length]),
			),
			diffs: [
				...changed.map(({ path, text, hunks }) =>
					unified(path, text, hunks),
				),
				...created.map(({ path, text }) => {
					const [, , ...rest] = unified(path, "", [
						{
							line: 1,
							old: [],
							new: text.match(/[^\n]*\n/g) ?? [],
						},
					]);
					return ["--- /dev/null", `+++ b/${path}`, ...rest];
				}),
			],
			format: this.ownFiles.hasScript("format")
				? getRunScriptCommand(packageManagerOf(this.p.root), "format")
				: undefined,
			...(plan && { plan }),
		};
	}

	/** What no rule of a class or a module has named: ProviderManager and inScope(). */
	private customScopes(): void {
		const { p } = this;
		const loaded = loadedFrom(
			p.ts,
			join(p.root, p.sourceRoot, `${p.entryPoint}.ts`),
			p.options,
		);
		const controllers = controllersIn(p.files.map(({ text }) => text));
		for (const file of p.files) {
			// v4 does not know a class whose file nothing imports.
			if (!p.isSource(file) || loaded?.has(file.fileName) === false)
				continue;
			const path = p.path(file);
			for (const one of customScopesIn(
				p.ts,
				path,
				file.text,
				controllers,
			)) {
				const isNamed = this.findings.some(
					({ level, file: at, line }) =>
						level === "blocked" &&
						at === path &&
						one.line <= line &&
						line <= one.end,
				);
				if (isNamed) continue;
				this.reporter("*")(
					"blocked",
					"no-v5-form",
					{ file: path, line: one.line },
					`${one.name} has the custom scope ${JSON.stringify(one.scope)}, and 5.0 refuses one (EXP4013): ${SCOPE_WHY}`,
					`Register it ${SCOPE_FIX}`,
				);
			}
		}
	}

	private teachesBeside(): boolean {
		const agents = join(this.p.root, "AGENTS.md");
		return (
			existsSync(agents) &&
			readFileSync(agents, "utf8").includes(V5_BESIDE_V4)
		);
	}

	/** Facts of the result that ask for nothing. */
	private notes(): Array<string> {
		const keeps = [...this.keeps];
		// Nobody can tell before: the rewrite needs what the rules make sure of.
		if (this.slices.some(({ selected, blocked }) => selected && blocked))
			keeps.unshift(
				"More may follow for a blocked module: a type-error, since it is rewritten and compiled only once nothing else blocks it, and what is said of the routes that move.",
			);
		if (this.edits.size === 0) return keeps;
		const empty = this.slices
			.filter((slice) => !stays(slice))
			.flatMap(({ routes }) => routes)
			.filter(({ saysEmpty }) => saysEmpty)
			.map(({ method, path }) => `${method} ${path}`);
		return empty.length === 0
			? keeps
			: [
					...keeps,
					`v4 answered 204 on these and dropped what the handler returns, so they say status: 204. Delete it to send the value: ${empty.join(", ")}.`,
				];
	}

	/**
	 * Sources first: package.json and the settings are last to say "v5". What
	 * `check` proves imports from `/next`, which the installed packages have;
	 * `last` is written over it once that passes.
	 */
	private writePlan(
		changed: ReadonlyArray<{ path: string; text: string }>,
		last: ReadonlyMap<TS.SourceFile, FileEdits>,
	): WritePlan {
		const { p } = this;
		const after = new Map(
			[...this.edits, ...this.fileEdits].map(([file, edits]) => [
				p.path(file),
				edits.apply(),
			]),
		);
		const final = new Map(
			[...last].map(([file, edits]) => [p.path(file), edits.apply()]),
		);
		const own = new Set(
			[...this.fileEdits.keys()].map((file) => p.path(file)),
		);
		const created = [...this.created].map(([file, after]) => ({
			path: relative(p.root, file),
			after,
			...(last.size > 0 &&
				alone(after) !== after && { last: alone(after) }),
		}));
		const files = changed
			.map(({ path, text }) => ({
				path,
				before: text,
				after: after.get(path) ?? text,
				...(final.has(path) && { last: final.get(path)! }),
			}))
			.sort((a, b) => Number(own.has(a.path)) - Number(own.has(b.path)));
		return {
			root: p.root,
			files: [...created, ...files],
			...(this.edits.size > 0 && {
				v4: {
					sourceRoot: p.sourceRoot,
					entryPoint: p.entryPoint,
					stays: !this.isWhole,
					isEmpty: this.slices.length === 0,
				},
				wasMixed: this.reading.v5 !== undefined,
			}),
			app: join(p.sourceRoot, "app.ts"),
			// One an earlier run wrote, where this one only cleans up.
			env: created[0]?.path ?? this.envFile(),
			needsMicro: this.edits.size > 0,
		};
	}

	/** The file an earlier run wrote, which `main.ts` imports first. */
	private envFile(): string | undefined {
		return ["env.ts", "load-env.ts"]
			.map((name) => join(this.p.sourceRoot, name))
			.find((path) =>
				this.p.files.some(
					(file) =>
						this.p.path(file) === path &&
						file.text.includes("loadEnvSync"),
				),
			);
	}

	private command(): string {
		const without = this.options.without.filter(Boolean).join(",");
		return [
			"expressots upgrade",
			...this.options.modules,
			...(without ? [`--without ${without}`] : []),
		].join(" ");
	}
}

/** v5's names from `@expressots/core`, where nothing of v4 is left. */
const alone = (text: string): string => text.replaceAll(V5_BESIDE_V4, V5_ALONE);

/** A route, and the method that answers it. */
type Served = Pick<Route, "method" | "path" | "handler">;

/** Whether nothing is left for `route` after `first`. */
const hides = (first: Served, route: Served): boolean =>
	answering(first) === answering(route) || covers(first.path, route.path);

/** What `createApp()` compares: two routes with the same are EXP1009. */
function answering({ method, path }: { method: string; path: string }): string {
	return `${method} ${path.replace(/:[^/]+/g, ":")}`;
}

/** "A", "A and B", "A, B and C". */
function listed(names: ReadonlyArray<string>): string {
	return names.length < 2
		? names.join("")
		: `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function shownRoutes(routes: ReadonlyArray<Route>): string {
	return [
		...new Set(routes.map(({ method, path }) => `${method} ${path}`)),
	].join(", ");
}

/** Whether a request of one method could be a route's of another. */
function sameMethod(method: string, other: string): boolean {
	return (
		method === other ||
		other === "ALL" ||
		(method === "GET" && other === "HEAD")
	);
}

/** A slice that stays on v4. */
function stays(slice: Slice): boolean {
	return slice.blocked || !slice.selected;
}

function keysWhere<K, V>(
	map: ReadonlyMap<K, V>,
	test: (value: V) => boolean,
): Array<K> {
	return [...map].filter(([, value]) => test(value)).map(([key]) => key);
}

/** Whether a path is this one or below it: `/api/x` for `/api`, not `/apiary`. */
function startsWithPath(path: string, start: string): boolean {
	const read = (one: string): string => `${joinPath(one)}/`.toLowerCase();
	return read(path).startsWith(read(start));
}

/** Whether one request could have both paths. A pattern of Express's own is taken as any text. */
export function overlaps(path: string, other: string): boolean {
	const read = (one: string): Array<string> =>
		joinPath(one).toLowerCase().split("/").filter(Boolean);
	const isRest = (part: string): boolean => /[*(){}[\]?+!\\]/.test(part);
	const [parts, others] = [read(path), read(other)];
	for (let index = 0; ; index++) {
		const [part, against] = [parts[index], others[index]];
		if (
			(part !== undefined && isRest(part)) ||
			(against !== undefined && isRest(against))
		)
			return true;
		if (part === undefined || against === undefined)
			return part === against;
		if (part === against || (part.includes(":") && against.includes(":")))
			continue;
		if (!covers(part, against) && !covers(against, part)) return false;
	}
}
