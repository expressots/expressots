/**
 * What `expressots generate` writes compiles, loses no file and doubles no
 * class name: in v4's two layouts, with the config of templates/application,
 * and in a v5 project.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const loadConfigMock = jest.fn();
const printed: Array<string> = [];
const asked: Array<string> = [];

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => loadConfigMock() },
}));
jest.mock("../../src/utils/cli-ui", () => {
	const print = (message: string): void => void printed.push(message);
	return {
		...jest.requireActual("../../src/utils/cli-ui"),
		printError: print,
		printSuccess: print,
		printWarning: print,
		printGenerateSuccess: (schematic: string, file: string) =>
			print(`${schematic}: ${file}`),
	};
});
// "Overwrite?" is answered with yes.
jest.mock("../../src/utils/verify-file-exists", () => ({
	verifyIfFileExists: async (file: string): Promise<void> => {
		if (fs.existsSync(file)) asked.push(file);
	},
}));

import { createTemplate } from "../../src/generate/form";
import { fileSuffixes } from "../../src/generate/utils/command-utils";

const PACKAGES = path.resolve(__dirname, "../../..");
const CORE = path.join(PACKAGES, "core");
const LAYOUTS = ["opinionated", "nonopinionated", "v5"] as const;
type Layout = (typeof LAYOUTS)[number];

/** The map in templates/application/expressots.config.ts. */
const FOLDERS = {
	controller: "useCases",
	usecase: "useCases",
	dto: "useCases",
	module: "useCases",
	provider: "providers",
	entity: "entities",
	middleware: "middleware",
	interceptor: "interceptors",
	event: "events",
	handler: "events",
	guard: "guards",
	config: "config",
};

const APP_V4 = `import { AppExpress } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

export class App extends AppExpress {
    readonly container = this.configContainer([CreateModule([])]);
}
`;
const APP_V5 = `import { createApp } from "@expressots/core/next";

export const app = createApp([], {});
`;

let originalCwd: string;
let dir: string;

const setup = (
	layout: Layout,
	scaffoldSchematics: Record<string, string> | undefined = FOLDERS,
): void => {
	loadConfigMock.mockResolvedValue({
		sourceRoot: "src",
		scaffoldPattern: "kebab-case",
		opinionated: layout !== "nonopinionated",
		...(layout === "v5" ? { preview: "v5" } : { scaffoldSchematics }),
	});
	fs.writeFileSync("src/app.ts", layout === "v5" ? APP_V5 : APP_V4);
};
/** Runs `g <schematic> <target> [method] [--event <event>]`. */
const g = (command: string): Promise<string> => {
	const [words, event] = command.split(" --event ");
	const [schematic, target, method] = words.split(" ");
	return createTemplate({
		schematic,
		path: target,
		method: method as string,
		event,
	});
};
const read = (file: string): string => fs.readFileSync(file, "utf8");
const files = (): Array<string> =>
	fs
		.readdirSync("src", { recursive: true, encoding: "utf8" })
		.map((file) => file.replace(/\\/g, "/"))
		.filter((file) => file.endsWith(".ts") && file !== "app.ts")
		.sort();
const declared = (): Array<string> =>
	files()
		.flatMap((file) => [
			...read(`src/${file}`).matchAll(
				/^export (?:class|const|interface) (\w+)/gm,
			),
		])
		.map((match) => match[1])
		.sort();
/** The compiler's errors in the project, not in the packages it imports. */
const typeErrors = (core: "compat" | "core" = "compat"): Array<string> => {
	const source = (name: string): Array<string> => [
		path.join(PACKAGES, name, "src/index.ts"),
	];
	fs.writeFileSync(
		"tsconfig.check.json",
		JSON.stringify({
			compilerOptions: {
				target: "ES2022",
				lib: ["ES2022", "DOM"],
				module: "commonjs",
				moduleResolution: "node",
				esModuleInterop: true,
				experimentalDecorators: true,
				emitDecoratorMetadata: true,
				strict: true,
				// As in templates/application.
				strictPropertyInitialization: false,
				skipLibCheck: true,
				noEmit: true,
				types: [],
				paths: {
					"@expressots/core/next": [
						path.join(CORE, "src/next/index.ts"),
					],
					// As a v4 project has it: compat under core's name.
					"@expressots/core": source(core),
					"@expressots/core-v5": source("core"),
					"@expressots/core-v5/diagnostics": [
						path.join(CORE, "src/diagnostics/index.ts"),
					],
					"@expressots/shared": source("shared"),
					"@expressots/adapter-express": source("adapter-express"),
					express: [path.join(CORE, "node_modules/@types/express")],
					zod: [path.join(CORE, "node_modules/zod")],
					"@useCases/*": ["./src/useCases/*"],
					"@events/*": ["./src/events/*"],
				},
			},
			include: ["src/**/*.ts"],
		}),
	);
	const tsc = spawnSync(
		process.execPath,
		[
			path.join(CORE, "node_modules/typescript/bin/tsc"),
			"-p",
			"tsconfig.check.json",
		],
		{ encoding: "utf8" },
	);
	expect(tsc.stderr).toBe("");
	return tsc.stdout.split("\n").filter((line) => line.startsWith("src/"));
};

beforeEach(() => {
	printed.length = 0;
	asked.length = 0;
	originalCwd = process.cwd();
	dir = fs.mkdtempSync(path.join(os.tmpdir(), "g-code-"));
	process.chdir(dir);
	fs.mkdirSync("src");
	fs.writeFileSync(
		"package.json",
		`{"dependencies":{"zod":"4","@expressots/adapter-express":"^5.0.0"}}`,
	);
	fs.writeFileSync("tsconfig.json", `{"compilerOptions":{}}`);
	jest.spyOn(console, "log").mockImplementation(() => undefined);
	jest.spyOn(process, "exit").mockImplementation((code) => {
		throw new Error(`exit ${code}`);
	});
});

afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(dir, { recursive: true, force: true });
	jest.restoreAllMocks();
});

describe("what g writes compiles", () => {
	it.each(LAYOUTS)(
		"%s: services of two features, and handlers of an event",
		async (layout) => {
			setup(layout);
			await g("event UserCreated");
			await g("event mail/sent");
			for (const command of [
				"handler Welcome --event UserCreated",
				"handler Goodbye --event UserCreatedEvent",
				"handler user/late --event user-created",
				"handler Log --event Sent",
				"service order/create post",
				"service bill/create post",
				"service health",
				"controller pay/list",
				"usecase pay/list",
				"dto pay/list",
				"provider mail",
				"entity item",
				"guard owner",
				"interceptor timing",
			])
				await g(command);
			// Their short names are imports of the file.
			for (const command of {
				opinionated: [
					"service cart/create/",
					"middleware app/expresso",
					"config app-define",
				],
				nonopinionated: ["module cart/create", "interceptor app/i"],
				v5: ["handler app/event --event UserCreated"],
			}[layout])
				await g(command);
			expect(typeErrors()).toEqual([]);
			expect(new Set(declared()).size).toBe(declared().length);
			expect(asked).toEqual([]);
		},
		130_000,
	);
});

describe("a project with no `preview` in its config", () => {
	const plain = (dependencies: Record<string, string>): void => {
		loadConfigMock.mockResolvedValue({
			sourceRoot: "src",
			scaffoldPattern: "kebab-case",
			opinionated: true,
		});
		fs.writeFileSync("package.json", JSON.stringify({ dependencies }));
		fs.writeFileSync("src/app.ts", APP_V5.replace("core/next", "core"));
	};

	it("on core 5, without the adapter: v5 code, from @expressots/core", async () => {
		plain({ "@expressots/core": "^5.0.0", zod: "4" });
		for (const command of [
			"event UserCreated",
			"handler Welcome --event UserCreated",
			"service order/create post",
			"controller pay/list",
			"usecase pay/list",
			"dto pay/list",
			"module stock",
			"provider mail",
			"entity item",
			"guard owner",
			"interceptor timing",
		])
			await g(command);

		const from = (file: string): Array<string> =>
			[...read(file).matchAll(/from "(@expressots\/[^"]+)"/g)].map(
				(match) => match[1],
			);
		const imports = files().flatMap((file) => from(`src/${file}`));
		expect(imports.length).toBeGreaterThanOrEqual(8);
		expect(new Set(imports)).toEqual(new Set(["@expressots/core"]));
		expect(read("src/app.ts")).toContain("createApp([OrderModule");
		expect(typeErrors("core")).toEqual([]);
	}, 130_000);

	it.each(["service order/create post", "controller ping", "provider mail"])(
		"with neither core nor the adapter: g %s is refused",
		async (command) => {
			plain({ express: "^5.0.0" });
			const app = read("src/app.ts");
			await expect(g(command)).rejects.toThrow("exit 1");
			expect(printed).toEqual([
				"No package.json here or above lists @expressots/core or @expressots/adapter-express, so this may be a v4 or a v5 project. Install @expressots/core for v5; a v4 project also has @expressots/adapter-express.",
			]);
			expect(files()).toEqual([]);
			expect(read("src/app.ts")).toBe(app);
		},
	);
});

describe("the event a handler imports", () => {
	it.each([
		["opinionated", "UserCreated", "events/", "@events/user-created.event"],
		[
			"opinionated",
			"UserCreatedEvent",
			"events/",
			"@events/user-created.event",
		],
		["nonopinionated", "UserCreated", "", "./user-created.event"],
		["nonopinionated", "UserCreatedEvent", "", "./user-created.event"],
	] as const)("%s: --event %s", async (layout, event, folder, from) => {
		setup(layout);
		await g("event UserCreated");
		await g(`handler Welcome --event ${event}`);
		const handler = read(`src/${folder}welcome.handler.ts`);
		expect(handler).toContain(
			`import { UserCreatedEvent } from "${from}";`,
		);
		expect(handler).toContain("@OnEvent(UserCreatedEvent)");
	});

	it("v5: is the class as it was named", async () => {
		setup("v5");
		await g("event UserCreated");
		await g("handler Welcome --event UserCreatedEvent");
		expect(read("src/events/welcome.handler.ts")).toContain(
			`import { UserCreated } from "./user-created.event";`,
		);
	});

	it("is found in a folder, and under a name of scaffoldSchematics", async () => {
		setup("nonopinionated", { event: "evt" });
		await g("event user/UserCreated");
		await g("handler mail/Welcome --event UserCreated");
		expect(files()).toContain("user/user-created.evt.ts");
		expect(read("src/mail/welcome.handler.ts")).toContain(
			`import { UserCreatedEvent } from "../user/user-created.evt";`,
		);
	});

	it.each([
		["opinionated", "src/events/paid.event.ts", "PaidEvent"],
		["nonopinionated", "src/paid.event.ts", "PaidEvent"],
		["v5", "src/events/paid.event.ts", "Paid"],
	] as const)(
		"%s: one that is missing is what the printed command writes",
		async (layout, file, name) => {
			setup(layout);
			await g("handler Welcome --event Paid");
			expect(printed).toContain(
				`${file} does not exist yet: expressots g ev paid`,
			);
			await g("event paid");
			expect(read(file)).toContain(`export class ${name} {`);
			const handler = layout === "nonopinionated" ? "" : "events/";
			expect(read(`src/${handler}welcome.handler.ts`)).toContain(
				`import { ${name} } from`,
			);
		},
	);
});

describe("a name scaffoldSchematics gives to two schematics", () => {
	it("is used by neither: a service has its four files", async () => {
		setup("nonopinionated");
		await g("service user/find");
		expect(files()).toEqual([
			"user/find.controller.ts",
			"user/find.dto.ts",
			"user/find.module.ts",
			"user/find.usecase.ts",
		]);
		expect(printed).toHaveLength(4);
	});

	it("nor by one schematic on its own", async () => {
		setup("nonopinionated");
		await g("controller user/find");
		await g("usecase user/find");
		await g("event paid");
		await g("handler paid --event paid");
		expect(asked).toEqual([]);
		expect(files()).toEqual([
			"paid.event.ts",
			"paid.handler.ts",
			"user/find.controller.ts",
			"user/find.usecase.ts",
		]);
	});

	it("leaves the others their names", () => {
		expect(fileSuffixes(FOLDERS)).toMatchObject({
			controller: "controller",
			module: "module",
			event: "event",
			provider: "providers",
			guard: "guards",
		});
		expect(fileSuffixes({ usecase: "case" })).toMatchObject({
			usecase: "case",
			controller: "controller",
		});
	});

	it("looks again at a name that is free no more, and at the case", () => {
		// usecase and dto go back to their names, and provider had `dto`.
		expect(
			fileSuffixes({ usecase: "x", dto: "X", provider: "dto" }),
		).toMatchObject({
			usecase: "usecase",
			dto: "dto",
			provider: "provider",
		});
		// A swap has no collision.
		expect(fileSuffixes({ usecase: "dto", dto: "usecase" })).toMatchObject({
			usecase: "dto",
			dto: "usecase",
		});
	});
});

describe("a name the generated file imports", () => {
	it.each([
		["nonopinionated", "module order/create", "OrderCreateModule"],
		["nonopinionated", "service order/create", "OrderCreateModule"],
		["opinionated", "service order/create/", "OrderCreateModule"],
		["opinionated", "middleware app/expresso", "AppExpressoMiddleware"],
		["v5", "handler app/event --event Paid", "AppEventHandler"],
	] as const)("%s: g %s declares %s", async (layout, command, name) => {
		setup(layout);
		await g("event Paid");
		await g(command);
		expect(declared()).toContain(name);
	});

	it.each([
		["opinionated", "service create-user post", "service user-create post"],
		["opinionated", "service create/user", "service user/create"],
		["opinionated", "module create", "module app/create"],
		["opinionated", "config define", "config app-define"],
		["nonopinionated", "module create", "module app/create"],
		["nonopinionated", "interceptor i", "interceptor app/i"],
	] as const)(
		"%s: g %s is refused, and g %s works",
		async (layout, command, instead) => {
			setup(layout);
			await expect(g(command)).rejects.toThrow("exit 1");
			expect(printed.join()).toContain(
				`Nothing was written. Take another name or folder: expressots g ${instead}`,
			);
			expect(fs.readdirSync("src")).toEqual(["app.ts"]);
			await g(instead);
			expect(files()).not.toEqual([]);
		},
	);
});

describe("a name that begins with its schematic's, or ends with it", () => {
	const names = (schematic: string): Array<string> => [
		`${schematic}-x`,
		`x-${schematic}`,
	];
	const one = Object.keys(FOLDERS);

	it("nonopinionated: only the end is what scaffoldSchematics gives", async () => {
		setup("nonopinionated");
		const suffixes = fileSuffixes(FOLDERS);
		for (const schematic of one)
			for (const name of names(schematic))
				await g(`${schematic} ${name} --event Paid`);
		const grouped = ["controller", "usecase", "dto", "module"];
		expect(files()).toEqual(
			one
				.flatMap((schematic) =>
					names(schematic).map(
						(name) =>
							`${grouped.includes(schematic) ? `${name}/` : ""}${name}.${suffixes[schematic]}.ts`,
					),
				)
				.sort(),
		);
	});

	it.each(["opinionated", "v5"] as const)(
		"%s: the file keeps the name",
		async (layout) => {
			setup(layout);
			const root = layout === "v5" ? "" : "useCases/";
			for (const [schematic, file] of [
				["provider", "providers/provider-x.provider.ts"],
				["entity", "entities/entity-x.entity.ts"],
				["guard", "guards/guard-x.guard.ts"],
				["interceptor", "interceptors/interceptor-x.interceptor.ts"],
				["event", "events/event-x.event.ts"],
				["handler", "events/handler-x.handler.ts"],
				["controller", `${root}controller/x/x.controller.ts`],
				["usecase", `${root}usecase/x/x.usecase.ts`],
				["dto", `${root}dto/x/x.dto.ts`],
				["module", `${root}module/x/x.module.ts`],
			]) {
				await g(`${schematic} ${schematic}-x --event EventX`);
				expect(files()).toContain(file);
			}
		},
	);
});

describe("the route in the opinionated layout", () => {
	const route = (file: string): string | undefined =>
		/^@controller\("([^"]*)"\)/m.exec(read(`src/useCases/${file}`))?.[1];

	it.each(["service", "controller"])(
		"g %s: is the feature's, and the second resource's name is added",
		async (schematic) => {
			setup("opinionated");
			await g(`${schematic} user/create`);
			await g(`${schematic} user/findAll`);
			await g(`${schematic} order-list`);
			expect(route("user/create.controller.ts")).toBe("/user");
			expect(route("user/find-all.controller.ts")).toBe("/user/find-all");
			expect(route("order/list/list.controller.ts")).toBe("/order/list");
			expect(printed.filter((line) => /the route/.test(line))).toEqual([
				"src/useCases/user/create.controller.ts has the route /user: this one is /user/find-all",
			]);
		},
	);

	it("says so when no folder makes it another", async () => {
		setup("opinionated");
		fs.writeFileSync("src/a.ts", `@controller("/user/")\nclass A {}\n`);
		await g("controller user");
		expect(route("user/user.controller.ts")).toBe("/user");
		expect(printed).toContain(
			"src/a.ts has the route /user too: change one of them",
		);
	});

	it("stays when its own file is written again", async () => {
		setup("opinionated");
		for (const name of ["create", "list", "create", "list"])
			await g(`service user/${name}`);
		expect(route("user/create.controller.ts")).toBe("/user");
		expect(route("user/list.controller.ts")).toBe("/user/list");
	});
});

describe("a v4 route is taken by the same method on the same path", () => {
	const routes = (): Record<string, string> =>
		Object.fromEntries(
			files().flatMap((file) =>
				[
					...read(`src/${file}`).matchAll(
						/^@controller\("([^"]*)"/gm,
					),
				].map((match) => [
					path.basename(file, ".controller.ts"),
					match[1],
				]),
			),
		);
	const said = (): Array<string> =>
		printed.filter((line) => /the route/.test(line));
	const own = (body: string, head = `@controller("/user")`): void =>
		fs.writeFileSync(
			"src/own.ts",
			`import { controller, All, Delete, Get, Get as Read, Head, Http, Method, Post, Put, Version } from "@expressots/adapter-express";
import * as http from "@expressots/adapter-express";
import { postConstruct } from "@expressots/core";
import { Cached, GetUser } from "./decorators";
${head}
class Own {
	${body}
}
`,
		);

	it.each(["service", "controller"])(
		"opinionated: g %s: each method of a feature keeps the route",
		async (schematic) => {
			setup("opinionated");
			for (const command of [
				"user/create post",
				"user/list get",
				"user/replace put",
				"user/change patch",
				"user/remove delete",
			])
				await g(`${schematic} ${command}`);
			expect(Object.values(routes())).toEqual(Array(5).fill("/user"));
			expect(said()).toEqual([]);
			await g(`${schematic} user/find get`);
			await g(`${schematic} user/erase delete`);
			expect(routes()).toMatchObject({
				find: "/user/find",
				erase: "/user/erase",
			});
			expect(said()).toEqual([
				"src/useCases/user/list.controller.ts has the route /user: this one is /user/find",
				"src/useCases/user/remove.controller.ts has the route /user: this one is /user/erase",
			]);
		},
	);

	it("nonopinionated: another method shares the route, and the same does not", async () => {
		setup("nonopinionated");
		own("@Post() add() {}", `@controller("list")`);
		await g("service order/list get");
		expect(routes().list).toBe("/list");
		await g("service bill/list post");
		expect(read("src/bill/list.controller.ts")).toContain(
			`@controller("/bill/list")`,
		);
		expect(said()).toEqual([
			"src/own.ts has the route /list: this one is /bill/list",
		]);
	});

	it.each(["service", "controller"])(
		"nonopinionated: g %s: the new controller counts for its method",
		async (schematic) => {
			setup("nonopinionated");
			for (const [folder, method] of [
				["user", "post"],
				["bill", "get"],
				["cart", "put"],
				["item", "patch"],
				["shop", "delete"],
			]) {
				await g(`${schematic} ${folder}/create ${method}`);
				const written = read(`src/${folder}/create.controller.ts`);
				const verb = method[0].toUpperCase() + method.slice(1);
				expect(written).toContain(
					`import { controller, ${verb} } from "@expressots/adapter-express";

@controller("/create")
`,
				);
				expect(written).toContain(`
    @${verb}("/")
    execute() {
        return "Ok";
    }
}
`);
			}
			expect(said()).toEqual([]);
			// Neither has an id in its path.
			await g(`${schematic} mail/create delete`);
			expect(said()).toEqual([
				"src/shop/create.controller.ts has the route /create: this one is /mail/create",
			]);
			expect(typeErrors()).toEqual([]);
		},
		130_000,
	);

	it("nonopinionated: without a method the class is empty, and takes its prefix", async () => {
		setup("nonopinionated");
		await g("service user/create");
		expect(read("src/user/create.controller.ts")).toBe(
			`import { controller } from "@expressots/adapter-express";

@controller("/create")
export class UserCreateController {}
`,
		);
		await g("service bill/create post");
		expect(said()).toEqual([
			"src/user/create.controller.ts has the route /create: this one is /bill/create",
		]);
	});

	it.each([
		["another path", `@Get("/me") me() {}`, "get", false],
		["a path left out", "@Get() all() {}", "get", true],
		[
			"another case",
			`@Get("/") all() {}`,
			"get",
			true,
			`@controller("/USER/")`,
		],
		["another name", `@Read("/") all() {}`, "get", true],
		["a namespace", `@http.Get("/") all() {}`, "post", false],
		["a comment", `/* @Post("/") */ @Get("/") all() {}`, "post", false],
		["HEAD, for a GET", `@Head("/") head() {}`, "get", false],
		["All", `@All("/") any() {}`, "put", true],
		["All of another path", `@All("/:id") any() {}`, "put", false],
		["All of an id", `@All("/:id") any() {}`, "delete", true],
		["another parameter", `@Delete("/:userId") drop() {}`, "delete", true],
		["a pattern", `@Delete("/:id(\\\\d+)") drop() {}`, "delete", true],
		["a DELETE without an id", `@Delete("/") drop() {}`, "delete", false],
		[
			"what the path has of the prefix",
			`@Get("/user") all() {}`,
			"get",
			true,
			`@controller("/")`,
		],
		[
			"one more decorator",
			`@Http(201) @Cached(5) @Get("/") all() {}`,
			"post",
			false,
		],
		[
			"a method that is no route",
			`@postConstruct() init() {} @Get("/") all() {}`,
			"post",
			false,
		],
		// What cannot be read takes the whole prefix.
		["a computed path", "@Get(PATH) all() {}", "post", true],
		["a template", "@Get(`/${PATH}`) all() {}", "post", true],
		["a wildcard", `@Get("/*all") all() {}`, "post", true],
		[
			"an unknown decorator",
			`@Get("/") all() {} @GetUser() me() {}`,
			"post",
			true,
		],
		["@Method", `@Method("get", "/") all() {}`, "post", true],
		[
			"@Version",
			`@Get("/") all() {}`,
			"post",
			true,
			`@controller("/user") @Version(1)`,
		],
		["no route yet", "", "post", true],
	] as const)("%s", async (...[, body, method, isTaken, head]) => {
		setup("opinionated");
		own(body, head);
		await g(`service user/new ${method}`);
		expect(routes().new).toBe(isTaken ? "/user/new" : "/user");
	});

	it("a base class may have routes, and v3's has none", async () => {
		setup("opinionated");
		const extending = (base: string): void =>
			fs.writeFileSync(
				"src/own.ts",
				`import { controller, Get } from "@expressots/adapter-express";
@controller("/user")
class Own extends ${base} {
	@Get("/") all() {}
}
`,
			);
		extending("BaseController");
		await g("controller user/add post");
		expect(routes().add).toBe("/user");
		fs.rmSync("src/useCases", { recursive: true });
		extending("Crud");
		await g("controller user/add post");
		expect(routes().add).toBe("/user/add");
	});
});

describe("a route a v5 project answers already (EXP1009)", () => {
	const USERS = `@controller("/users")
export class Users {
	@GET("/")
	list() {}
	@GET("/:userId/orders")
	orders() {}
	@DELETE("/:userId")
	remove() {}
	// @POST("/")
}
`;

	it.each([
		["service users", "GET /users", "service app/users"],
		["controller users", "GET /users", "controller app/users"],
		[
			"service users delete",
			"DELETE /users/:id",
			"service app/users delete",
		],
	])(
		"g %s is refused for %s, and g %s works",
		async (command, name, instead) => {
			setup("v5");
			fs.writeFileSync("src/own.ts", USERS);
			await expect(g(command)).rejects.toThrow("exit 1");
			expect(printed).toContain(
				`${name} is already in src/own.ts. Nothing was written. Take another name or folder: expressots g ${instead}`,
			);
			expect(files()).toEqual(["own.ts"]);
			await g(instead);
			expect(files()).toContain("app/users.controller.ts");
		},
	);

	it("is refused for the other spelling of a feature too", async () => {
		setup("v5");
		await g("service order-list");
		await expect(g("service order/list")).rejects.toThrow("exit 1");
		expect(printed.join()).toContain(
			"GET /order/list is already in src/order/list/list.controller.ts",
		);
	});

	it.each([
		["service users/me", "MeController"],
		["controller users/me", "MeController"],
		["service users/me/", "MeController"],
	])(
		"g %s goes in front of the route that would hide it",
		async (command, entry) => {
			setup("v5");
			await g("service users/get patch");
			const shown = (list: string): string =>
				`export const UsersModule = createModule([${list}]);`;
			const id = read("src/users/users.module.ts");
			fs.writeFileSync(
				"src/users/one.controller.ts",
				USERS.replace(`@GET("/")`, `@GET("/:id")`),
			);
			fs.writeFileSync(
				"src/users/users.module.ts",
				id.replace("[GetController]", "[GetController, Users]"),
			);
			await g(command);
			expect(printed.join("\n")).not.toContain("EXP1009");
			const file = files().find((one) => /me\.controller/.test(one))!;
			const module =
				files().find((one) => /me\/me\.module/.test(one)) ??
				"users/users.module.ts";
			expect(file).toBeDefined();
			expect(read(`src/${module}`)).toContain(
				shown(`GetController, ${entry}, Users`),
			);
		},
	);

	const LIST = (name: string, entries: string): string =>
		`import { createModule } from "@expressots/core/next";
export const ${name}Module = createModule([
	${entries},
]);
`;
	const APP = (list: string): string =>
		`import { createApp } from "@expressots/core/next";
export const app = createApp(${list}, {});
`;
	const ANY = `@controller("/")
export class Any {
	@GET("/:one/:two")
	any() {}
}
`;

	it.each([
		["AnyModule", "[ProfileModule, AnyModule]"],
		["[AnyModule]", "[ProfileModule, AnyModule]"],
		[
			"[\n\tFirst, // AnyModule\n\tAnyModule,\n]",
			"[\n\tFirst, // AnyModule\n\tProfileModule,\n\tAnyModule,\n]",
		],
	])(
		"a new module goes in front of the one that hides it: %s",
		async (list, expected) => {
			setup("v5");
			fs.writeFileSync("src/any.ts", `${ANY}${LIST("Any", "Any")}`);
			fs.writeFileSync("src/app.ts", APP(list));
			await g("service profile/me");
			expect(read("src/app.ts")).toContain(`createApp(${expected}, {})`);
		},
	);

	it("is refused where its module comes too late, and works after the fix", async () => {
		setup("v5");
		await g("service profile/list post");
		fs.writeFileSync("src/any.ts", `${ANY}${LIST("Any", "Any")}`);
		fs.writeFileSync("src/app.ts", APP("[AnyModule, ProfileModule]"));
		const before = files();
		await expect(g("service profile/me")).rejects.toThrow("exit 1");
		expect(printed).toContain(
			"List ProfileModule before AnyModule in src/app.ts first: GET /:one/:two in src/any.ts takes every request for GET /profile/me, and the application does not start with a route nothing can reach (EXP1009). Nothing was written.",
		);
		expect(files()).toEqual(before);
		fs.writeFileSync("src/app.ts", APP("[ProfileModule, AnyModule]"));
		await g("service profile/me");
		expect(files()).toContain("profile/me.controller.ts");
	});

	it("is refused where it would hide a later route", async () => {
		setup("v5");
		await g("service users/list");
		fs.writeFileSync(
			"src/me.ts",
			`${ANY.replace("GET", "DELETE").replace("/:one/:two", "/users/me")}${LIST("Any", "Any")}`,
		);
		fs.writeFileSync("src/app.ts", APP("[UsersModule, AnyModule]"));
		await expect(g("service users delete")).rejects.toThrow("exit 1");
		expect(printed.join("\n")).toContain(
			"List AnyModule before UsersModule in src/app.ts first: DELETE /users/:id takes every request for DELETE /users/me in src/me.ts",
		);
	});

	it("says what to list first where it lists nothing itself", async () => {
		setup("v5");
		fs.writeFileSync("src/own.ts", `${ANY}${LIST("Any", "Any")}`);
		await g("controller users/me");
		expect(printed.join("\n")).toContain(
			"List MeController before Any: GET /:one/:two in src/own.ts takes every request for GET /users/me",
		);
	});

	it("says so when it is listed too late already", async () => {
		setup("v5");
		await g("service users/me post");
		fs.writeFileSync("src/users/any.ts", ANY);
		const module = read("src/users/users.module.ts");
		fs.writeFileSync(
			"src/users/users.module.ts",
			module.replace("[MeController]", "[Any, MeController]"),
		);
		await g("service users/me");
		expect(printed.join("\n")).toContain("List MeController before Any: ");
	});

	it("takes another method, and its own file again", async () => {
		setup("v5");
		fs.writeFileSync("src/own.ts", USERS);
		await g("service users post");
		await g("service users post");
		expect(read("src/users/users.controller.ts")).toContain(
			`@controller("/users")`,
		);
	});
});

describe("the route without a layout", () => {
	it("is the short one, and the folder goes in front of the second", async () => {
		setup("nonopinionated");
		await g("controller order/list");
		await g("controller bill/list");
		await g("controller bill/get-all/");
		expect(read("src/order/list.controller.ts")).toContain(
			`@controller("/list")`,
		);
		expect(read("src/bill/list.controller.ts")).toContain(
			`@controller("/bill/list")`,
		);
		expect(read("src/bill/get-all/get-all.controller.ts")).toContain(
			`@controller("/getall")`,
		);
		expect(printed).toContain(
			"src/order/list.controller.ts has the route /list: this one is /bill/list",
		);
	});

	it("does not follow the class name", async () => {
		setup("nonopinionated");
		fs.writeFileSync("src/a.ts", "export class ListController {}\n");
		await g("controller bill/list");
		expect(read("src/bill/list.controller.ts")).toContain(
			`@controller("/list")\nexport class BillListController`,
		);
	});

	it("says so when no folder makes it another", async () => {
		setup("nonopinionated");
		fs.writeFileSync("src/a.ts", `@controller("/list/")\nclass A {}\n`);
		await g("controller list");
		expect(printed).toContain(
			"src/a.ts has the route /list too: change one of them",
		);
	});

	it("stays when its own file is written again", async () => {
		setup("nonopinionated");
		await g("controller order/list");
		await g("controller order/list");
		expect(read("src/order/list.controller.ts")).toContain(
			`@controller("/list")\nexport class ListController`,
		);
	});
});

describe("a taken name with no folder to put in front", () => {
	it.each([
		[
			"v5",
			"controller health",
			"HealthController",
			"controller app/health",
		],
		[
			"v5",
			"service health post",
			"HealthController",
			"service app/health post",
		],
		["v5", "event health", "Health", "event app-health"],
		[
			"opinionated",
			"controller health",
			"HealthController",
			"controller app/health",
		],
		["opinionated", "event a/health", "HealthEvent", "event a/a-health"],
		[
			"nonopinionated",
			"provider health",
			"HealthProviders",
			"provider app/health",
		],
		[
			"nonopinionated",
			"handler health --event Paid",
			"HealthHandler",
			"handler app/health --event paid",
		],
	] as const)(
		"%s: g %s is refused for %s, and g %s works",
		async (layout, command, name, instead) => {
			setup(layout);
			const source = `export class ${name} {}\n`;
			fs.writeFileSync("src/own.ts", source);
			const config = read("tsconfig.json");
			await expect(g(command)).rejects.toThrow("exit 1");
			expect(printed).toContain(
				`${name} is already in src/own.ts. Nothing was written. Take another name or folder: expressots g ${instead}`,
			);
			expect(files()).toEqual(["own.ts"]);
			expect(fs.readdirSync("src").sort()).toEqual(["app.ts", "own.ts"]);
			expect(read("tsconfig.json")).toBe(config);

			await g(instead);
			expect(read("src/own.ts")).toBe(source);
			expect(files().length).toBeGreaterThan(1);
			expect(new Set(declared()).size).toBe(declared().length);
		},
	);

	it("names a command whose module is free too", async () => {
		setup("v5");
		fs.writeFileSync("src/app.module.ts", "export const AppModule = 1;\n");
		fs.writeFileSync("src/own.ts", "export class HealthController {}\n");
		await expect(g("service health")).rejects.toThrow("exit 1");
		expect(printed.join()).toContain("expressots g service admin/health");
	});

	it("opinionated: a second module of a feature is refused, and the first is joined", async () => {
		setup("opinionated");
		await g("service bill");
		await expect(g("service bill/pay")).rejects.toThrow("exit 1");
		expect(printed.join()).toContain(
			"BillModule is already in src/useCases/bill/bill.module.ts",
		);
		expect(printed.join()).toContain("expressots g service bill-pay");
		await g("service bill-pay");
		expect(read("src/useCases/bill/bill.module.ts")).toContain(
			"CreateModule([BillController, PayController])",
		);
	});

	it.each(LAYOUTS)(
		"%s: a file written again is not in its own way",
		async (layout) => {
			setup(layout);
			await g("service health");
			const before = files().map((file) => read(`src/${file}`));
			await g("service health");
			expect(asked).not.toEqual([]);
			expect(files().map((file) => read(`src/${file}`))).toEqual(before);
		},
	);
});
