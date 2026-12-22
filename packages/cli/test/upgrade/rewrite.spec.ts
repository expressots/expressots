/**
 * Each rewrite, before and after. The cases are modules of one project. The
 * code before must compile against v4's types and the code after against
 * v5's, under v4's decorator settings and, for what holds no v4 decorator any
 * more, under the standard ones. Run on its own result, `upgrade` changes
 * nothing.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import type { UpgradeResult } from "../../src/upgrade/findings";
import { upgrade } from "../../src/upgrade/upgrade";
import { appWith, contents, project, removeProjects, run } from "./project";

jest.setTimeout(90_000);
afterAll(removeProjects);

interface Case {
	name: string;
	before: string;
	after: string;
	/** The module's list, or the whole module. */
	list?: string;
	module?: [string, string];
	files?: Record<string, string>;
}

/** Beside every case, as `./parts`. */
const PARTS = `import { provideSingleton } from "@expressots/core";
export { Mail } from "./mail";

@provideSingleton(Users)
export class Users { all(): Array<string> { return []; } }

export class Created { constructor(readonly id: string) {} }
export class Closed { constructor(readonly id: string) {} }
`;

// prettier-ignore
const CASES: Array<Case> = [
	{
		name: "a constructor's parameters become fields in its place",
		list: "One",
		before: `import { inject, provideSingleton } from "@expressots/core";
import { Mail, Users } from "./parts";

@provideSingleton(One)
export class One {
    constructor(
        @inject(Users) private readonly users: Users,
        @inject(Mail) public mail: Mail,
    ) {}

    run() { return this.users.all().length; }
}
`,
		after: `import { inject, provideSingleton } from "@expressots/core/next";
import { Mail, Users } from "./parts";

@provideSingleton()
export class One {
    private readonly users = inject(Users);
    public mail = inject(Mail);

    run() { return this.users.all().length; }
}
`,
	},
	{
		name: "a constructor with code stays, without its parameters",
		list: "One",
		before: `import { inject, provideSingleton } from "@expressots/core";
import { Users } from "./parts";

@provideSingleton(One)
export class One {
    readonly count: number;

    /** Counts once. */
    constructor(@inject(Users) private readonly users: Users) {
        this.count = this.users.all().length;
    }
}
`,
		after: `import { inject, provideSingleton } from "@expressots/core/next";
import { Users } from "./parts";

@provideSingleton()
export class One {
    readonly count: number;

    private readonly users = inject(Users);

    /** Counts once. */
    constructor() {
        this.count = this.users.all().length;
    }
}
`,
	},
	{
		name: "injected fields come before a first value that reads them",
		list: "One",
		before: `import { inject, provideSingleton } from "@expressots/core";
import { Users } from "./parts";

@provideSingleton(One)
export class One {
    // Read at the start.
    private readonly known = this.users.all();

    constructor(@inject(Users) private readonly users: Users) {}
}
`,
		after: `import { inject, provideSingleton } from "@expressots/core/next";
import { Users } from "./parts";

@provideSingleton()
export class One {
    private readonly users = inject(Users);
    // Read at the start.
    private readonly known = this.users.all();
}
`,
	},
	{
		name: "a property, with its marks and its type where the type says more",
		list: "One",
		before: `import { inject, optional, provideSingleton } from "@expressots/core";
import { Mail, Users } from "./parts";

interface Lister { all(): Array<string> }

@provideSingleton(One)
export class One {
    @inject(Users) private users!: Users;
    @inject(Users)
    protected readonly lister: Lister;

    constructor(@inject(Mail) @optional() private mail?: Mail) {}

    run() { this.mail?.send("a"); return [...this.users.all(), ...this.lister.all()]; }
}
`,
		after: `import { inject, provideSingleton } from "@expressots/core/next";
import { Mail, Users } from "./parts";

interface Lister { all(): Array<string> }

@provideSingleton()
export class One {
    private users = inject(Users);
    protected readonly lister: Lister = inject(Users);

    private mail = inject(Mail, { optional: true });

    run() { this.mail?.send("a"); return [...this.users.all(), ...this.lister.all()]; }
}
`,
	},
	{
		name: "a logger is made, and an emitter is v5's, under any name",
		list: "One",
		before: `import { EventEmitter as Emitter, inject, Logger, provideSingleton } from "@expressots/core";
import { Created } from "./parts";

@provideSingleton(One)
export class One {
    constructor(@inject(Emitter) private readonly events: Emitter, @inject(Logger) private readonly logger: Logger) {}

    async run(also: Emitter) { this.logger.info("run"); await also.emit(new Created("1")); await this.events.emit(new Created("2")); }
}
`,
		after: `import { Logger } from "@expressots/core";
import { EventEmitter, inject, provideSingleton } from "@expressots/core/next";
import { Created } from "./parts";

@provideSingleton()
export class One {
    private readonly events = inject(EventEmitter);
    private readonly logger = new Logger();

    async run(also: EventEmitter) { this.logger.info("run"); await also.emit(new Created("1")); await this.events.emit(new Created("2")); }
}
`,
	},
	{
		name: "comments in the parameters go with their fields",
		list: "One",
		before: `import { inject, provideSingleton } from '@expressots/core'; // v4
import { Mail, Users } from './parts';

@provideSingleton(One) // one is enough
export class One {
	constructor(
		// everyone
		@inject(Users) readonly users: Users,
		@inject(Mail) readonly mail: Mail, // tells them
	) {
		// nothing to do
	}
}
`,
		after: `import { inject, provideSingleton } from '@expressots/core/next'; // v4
import { Mail, Users } from './parts';

@provideSingleton() // one is enough
export class One {
	// nothing to do
	// everyone
	readonly users = inject(Users);
	// tells them
	readonly mail = inject(Mail);
}
`,
	},
	{
		name: "@provide() is once per application where nobody can tell, else per request",
		list: "Steady, Keeps, Stamped, Uses, Fresh",
		before: `import { inject, provide, provideTransient } from "@expressots/core";
import { Users } from "./parts";

@provide(Steady)
export class Steady { readonly limit = 10; @inject(Users) private users: Users; run() { return this.users.all(); } }

@provide(Keeps)
export class Keeps { private last = ""; run(name: string) { this.last = name; return this.last; } }

@provide(Stamped)
export class Stamped { readonly at = Date.now(); }

@provide(Uses)
export class Uses { @inject(Keeps) private keeps: Keeps; run() { return this.keeps.run("a"); } }

@provideTransient(Fresh)
export class Fresh { readonly items: Array<string> = []; }
`,
		after: `import {
    inject,
    provide,
    provideSingleton,
    provideTransient,
} from "@expressots/core/next";
import { Users } from "./parts";

@provideSingleton()
export class Steady { readonly limit = 10; private users = inject(Users); run() { return this.users.all(); } }

@provide()
export class Keeps { private last = ""; run(name: string) { this.last = name; return this.last; } }

@provide()
export class Stamped { readonly at = Date.now(); }

@provide()
export class Uses { private keeps = inject(Keeps); run() { return this.keeps.run("a"); } }

@provideTransient()
export class Fresh { readonly items: Array<string> = []; }
`,
	},
	{
		name: "a token of another class stays, and a listed class says its scope",
		list: "Plain, One",
		before: `import { inject, provide, provideSingleton } from "@expressots/core";

export abstract class Store { abstract all(): Array<string>; }

@provide(Store)
export class Memory implements Store { all(): Array<string> { return []; } }

export class Plain { run() { return 1; } }

@provideSingleton(One)
export class One { @inject(Store) private store: Store; run() { return this.store.all(); } }
`,
		after: `import { inject, provideSingleton } from "@expressots/core/next";

export abstract class Store { abstract all(): Array<string>; }

@provideSingleton(Store)
export class Memory implements Store { all(): Array<string> { return []; } }

@provideSingleton()
export class Plain { run() { return 1; } }

@provideSingleton()
export class One { private store = inject(Store); run() { return this.store.all(); } }
`,
	},
	{
		name: "a generic class keeps what it is of",
		list: "One",
		before: `import { inject, provideSingleton } from "@expressots/core";

@provideSingleton(Box)
export class Box<T> { all(): Array<T> { return []; } }

@provideSingleton(One)
export class One { constructor(@inject(Box) private readonly box: Box<string>) {} run(): Array<string> { return this.box.all(); } }
`,
		after: `import { inject, provideSingleton } from "@expressots/core/next";

@provideSingleton()
export class Box<T> { all(): Array<T> { return []; } }

@provideSingleton()
export class One { private readonly box = inject<Box<string>>(Box); run(): Array<string> { return this.box.all(); } }
`,
	},
	{
		name: "handlers keep v4's order",
		list: "First, Then, Zero, Alone",
		before: `import { IEventHandler, OnEvent, provide } from "@expressots/core";
import { Closed, Created } from "./parts";

/** The first. */
@provide(First)
@OnEvent(Created, { priority: 10 })
export class First implements IEventHandler<Created> { async handle(event: Created): Promise<void> { void event; } }

@OnEvent(Created)
@provide(Then)
export class Then implements IEventHandler<Created> { handle(event: Created): void { void event; } }

@provide(Zero)
@OnEvent(Created, { priority: 0 })
export class Zero implements IEventHandler<Created> { handle(event: Created): void { void event; } }

@provide(Alone)
@OnEvent(Closed)
export class Alone implements IEventHandler<Closed> { handle(event: Closed): void { void event; } }
`,
		after: `import { type EventHandler, onEvent } from "@expressots/core/next";
import { Closed, Created } from "./parts";

/** The first. */
@onEvent(Created, { priority: 10 })
export class First implements EventHandler<Created> { async handle(event: Created): Promise<void> { void event; } }

@onEvent(Created, { priority: 100 })
export class Then implements EventHandler<Created> { handle(event: Created): void { void event; } }

@onEvent(Created, { priority: 100 })
export class Zero implements EventHandler<Created> { handle(event: Created): void { void event; } }

@onEvent(Closed)
export class Alone implements EventHandler<Closed> { handle(event: Closed): void { void event; } }
`,
	},
	{
		name: "the life cycle",
		list: "Pool",
		before: `import * as core from "@expressots/core";
import type { IShutdown } from "@expressots/core";

@core.provideSingleton(Pool)
export class Pool implements core.IBootstrap, IShutdown {
    private open = false;
    async bootstrap(): Promise<void> { this.open = true; }
    async shutdown(): Promise<void> { this.open = false; }
}
`,
		after: `import {
    type Bootstrap,
    provideSingleton,
    type Shutdown,
} from "@expressots/core/next";

@provideSingleton()
export class Pool implements Bootstrap, Shutdown {
    private open = false;
    async bootstrap(): Promise<void> { this.open = true; }
    async shutdown(): Promise<void> { this.open = false; }
}
`,
	},
	{
		name: "beside an import of v5, and through a file of the project",
		list: "One",
		before: `import { type Principal } from "@expressots/core/next";
import { inject, provideSingleton } from "./framework";
import { Users } from "./parts";

@provideSingleton(One)
export class One { @inject(Users) private users: Users; run(who: Principal) { return [who, this.users.all()]; } }
`,
		after: `import { type Principal, inject, provideSingleton } from "@expressots/core/next";
import { Users } from "./parts";

@provideSingleton()
export class One { private users = inject(Users); run(who: Principal) { return [who, this.users.all()]; } }
`,
		files: { "framework.ts": `export { inject, provideSingleton } from "@expressots/core";\n` },
	},
	{
		name: "what v4 finds by its import is listed",
		module: [
			`import { ContainerModule, CreateModule } from "@expressots/core";
import "./warm.cache";
import { One } from "./code";

export const MODULE: ContainerModule = CreateModule([
    One,
]);
`,
			`import { createModule } from "@expressots/core/next";
import { LateHandler } from "./late.handler";
import "./warm.cache";
import { One } from "./code";

export const MODULE = createModule([
    One,
    LateHandler,
]);
`,
		],
		before: `import { EventEmitter, inject, provideSingleton } from "@expressots/core";
import { Closing } from "./closing";
import "./late.handler";

@provideSingleton(One)
export class One { @inject(EventEmitter) private events: EventEmitter; run() { return this.events.emit(new Closing()); } }
`,
		after: `import { EventEmitter, inject, provideSingleton } from "@expressots/core/next";
import { Closing } from "./closing";
import "./late.handler";

@provideSingleton()
export class One { private events = inject(EventEmitter); run() { return this.events.emit(new Closing()); } }
`,
		files: {
			"warm.cache.ts": "export const warm = 1;\n",
			"closing.ts": "export class Closing {}\n",
			"late.handler.ts": `import { OnEvent, provide } from "@expressots/core";
import { Closing } from "./closing";

@provide(LateHandler)
@OnEvent(Closing)
export class LateHandler { handle(event: Closing): void { void event; } }
`,
		},
	},
];

const MAIL = `import { provideSingleton } from "@expressots/core";

@provideSingleton(Mail)
export class Mail { send(to: string): void { void to; } }
`;

const dirOf = (index: number): string => `src/case-${index}`;
const moduleOf = (index: number): string => `Case${index}Module`;

let root: string;
let result: UpgradeResult;
let before: Record<string, string>;

/** Write the changes as `--json` gives them, line by line. */
function write({ changes }: UpgradeResult): void {
	for (const { file, edits } of changes) {
		const at = path.join(root, file);
		const lines = fs.readFileSync(at, "utf8").split("\n");
		for (const { line, old, new: now } of [...edits].reverse()) {
			const gone = old === "" ? 0 : old.split("\n").length;
			expect(lines.slice(line - 1, line - 1 + gone).join("\n")).toBe(old);
			lines.splice(
				line - 1,
				gone,
				...(now === "" ? [] : now.split("\n")),
			);
		}
		fs.writeFileSync(at, lines.join("\n"));
	}
}

/** What the compiler says of some files of the project. */
function errors(files: Array<string>, standard = false): Array<string> {
	const config = path.join(root, "tsconfig.json");
	const { options } = ts.parseJsonConfigFileContent(
		ts.readConfigFile(config, ts.sys.readFile).config,
		ts.sys,
		root,
	);
	const program = ts.createProgram(
		files.map((file) => path.join(root, file)),
		{
			...options,
			noEmit: true,
			...(standard && {
				experimentalDecorators: false,
				emitDecoratorMetadata: false,
			}),
		},
	);
	return program
		.getSourceFiles()
		.filter(({ fileName }) =>
			fileName.startsWith(`${root.split(path.sep).join("/")}/src`),
		)
		.flatMap((file) => [
			...program.getSyntacticDiagnostics(file),
			...program.getSemanticDiagnostics(file),
		])
		.map(
			({ file, messageText }) =>
				`${file?.fileName}: ${ts.flattenDiagnosticMessageText(messageText, " ")}`,
		);
}

beforeAll(() => {
	const files: Record<string, string> = {
		"src/app.ts": appWith(
			`[${CASES.map((_, n) => moduleOf(n)).join(", ")}]`,
			{
				before: CASES.map(
					(_, n) =>
						`import { ${moduleOf(n)} } from "./case-${n}/module";`,
				).join("\n"),
			},
		),
	};
	CASES.forEach((one, n) => {
		files[`${dirOf(n)}/code.ts`] = one.before;
		files[`${dirOf(n)}/parts.ts`] = PARTS;
		files[`${dirOf(n)}/mail.ts`] = MAIL;
		files[`${dirOf(n)}/module.ts`] = (
			one.module?.[0] ??
			`import { CreateModule } from "@expressots/core";
import { ${one.list} } from "./code";

export const MODULE = CreateModule([${one.list}]);
`
		).replace("MODULE", moduleOf(n));
		for (const [name, text] of Object.entries(one.files ?? {}))
			files[`${dirOf(n)}/${name}`] = text;
	});
	root = project(files);
	before = contents(root);
	expect(errors(["src/app.ts"])).toEqual([]);
	result = run(root);
	expect(contents(root)).toEqual(before);
	write(result);
});

it("finds every case ready", () => {
	expect(result.findings.filter(({ level }) => level === "blocked")).toEqual(
		[],
	);
});

const text = (file: string): string =>
	fs.readFileSync(path.join(root, file), "utf8");

it.each(CASES.map((one, n) => [one.name, n, one] as const))(
	"%s",
	(_name, n, one) => {
		expect(text(`${dirOf(n)}/code.ts`)).toBe(one.after);
		expect(text(`${dirOf(n)}/module.ts`)).toBe(
			(
				one.module?.[1] ??
				`import { createModule } from "@expressots/core/next";
import { ${one.list} } from "./code";

export const MODULE = createModule([${one.list}]);
`
			).replace("MODULE", moduleOf(n)),
		);
	},
);

it("gives code that compiles in both decorator modes", () => {
	const files = CASES.map((_, n) => `${dirOf(n)}/module.ts`);
	expect(errors(files)).toEqual([]);
	// What no module reaches is still v4, and v4 has no standard mode.
	const changed = result.changes.map(({ file }) => path.join(root, file));
	expect(
		errors(files, true).filter((error) =>
			changed.some((file) => error.startsWith(`${file}:`)),
		),
	).toEqual([]);
});

it("changes nothing on its own result", () => {
	const again = upgrade({ cwd: root, modules: [], without: [] });
	expect(again.json.changes).toEqual([]);
	expect(again.diffs).toEqual([]);
	expect(again.json.modules.map(({ status }) => status)).toEqual(
		CASES.map(() => "v5"),
	);
});
