/**
 * `expressots generate` in a v5 preview project (`preview: "v5"`): which
 * files it writes, how it wires them, what it refuses, and that what it
 * writes compiles against `@expressots/core/next`.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const loadConfigMock = jest.fn();

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => loadConfigMock() },
}));

const updateTsconfigPaths = jest.fn();
jest.mock("../../src/utils/update-tsconfig-paths", () => ({
	updateTsconfigPaths: (...args: Array<unknown>) =>
		updateTsconfigPaths(...args),
	generatePathAlias: jest.fn((f: string) => `@${f}`),
	getPathAliasForFolder: jest.fn((f: string) => `@${f}`),
}));

import { createTemplate } from "../../src/generate/form";

const REPO = path.resolve(__dirname, "../../../..");
const CORE = path.join(REPO, "packages/core");

const APP = `import { createApp, requireAuth } from "@expressots/core/next";
import { AppModule } from "./app.module";

export const app = createApp([AppModule], {
    guards: [requireAuth()],
});
`;

const APP_MODULE = `import { createModule } from "@expressots/core/next";

export const AppModule = createModule([]);
`;

let originalCwd: string;
let dir: string;

const read = (file: string): string =>
	fs.readFileSync(path.join(dir, file), "utf8");
const sources = (): Array<string> =>
	fs
		.readdirSync(path.join(dir, "src"), {
			recursive: true,
			encoding: "utf8",
		})
		.map((file) => file.replace(/\\/g, "/"))
		.filter((file) => file.endsWith(".ts"))
		.sort();
const exists = (file: string): boolean => fs.existsSync(path.join(dir, file));
const generate = (
	schematic: string,
	target: string,
	method = "get",
	extra = {},
) => createTemplate({ schematic, path: target, method, ...extra });

beforeEach(() => {
	originalCwd = process.cwd();
	dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-v5-"));
	process.chdir(dir);
	fs.mkdirSync("src");
	fs.writeFileSync("src/app.ts", APP);
	fs.writeFileSync("src/app.module.ts", APP_MODULE);
	loadConfigMock.mockReset();
	loadConfigMock.mockResolvedValue({
		entryPoint: "main",
		sourceRoot: "src",
		scaffoldPattern: "kebab-case",
		opinionated: true,
		preview: "v5",
	});
	updateTsconfigPaths.mockReset();
	jest.spyOn(console, "log").mockImplementation(() => undefined);
	jest.spyOn(console, "warn").mockImplementation(() => undefined);
	jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(dir, { recursive: true, force: true });
	jest.restoreAllMocks();
});

describe("g service in a v5 project", () => {
	it("writes the slice in a feature folder, the module, and the createApp entry", async () => {
		await generate("service", "user-create", "post");

		expect(read("src/user/create/create.controller.ts")).toMatchSnapshot(
			"controller",
		);
		expect(read("src/user/create/create.dto.ts")).toMatchSnapshot("dto");
		expect(sources()).toEqual([
			"app.module.ts",
			"app.ts",
			"user/create/create.controller.ts",
			"user/create/create.dto.ts",
			"user/user.module.ts",
		]);
		expect(read("src/user/user.module.ts")).toBe(
			`import { createModule } from "@expressots/core/next";\nimport { CreateController } from "./create/create.controller";\n\nexport const UserModule = createModule([CreateController]);\n`,
		);
		const app = read("src/app.ts");
		expect(app).toContain(
			`import { UserModule } from "./user/user.module";`,
		);
		expect(app).toContain("createApp([AppModule, UserModule], {");
		// Relative imports: no tsconfig alias.
		expect(updateTsconfigPaths).not.toHaveBeenCalled();
	});

	it.each(["get", "put", "patch", "delete"])(
		"writes a %s route",
		async (method) => {
			await generate("service", `order-${method}`, method);
			const base = `src/order/${method}/${method}`;
			expect({
				controller: read(`${base}.controller.ts`),
				dto: read(`${base}.dto.ts`),
			}).toMatchSnapshot();
		},
	);

	it("adds a second service to the feature's module, not to createApp twice", async () => {
		await generate("service", "user-create", "post");
		await generate("service", "user-list", "get");

		expect(read("src/user/user.module.ts")).toContain(
			"createModule([CreateController, ListController])",
		);
		const app = read("src/app.ts");
		expect(app.match(/import \{ UserModule \}/g)).toHaveLength(1);
		expect(app).toContain("createApp([AppModule, UserModule], {");
	});

	it("uses the module a feature folder already has", async () => {
		fs.mkdirSync("src/users");
		fs.writeFileSync(
			"src/users/user.module.ts",
			`import { createModule } from "@expressots/core/next";\n\nexport const UserModule = createModule([]);\n`,
		);
		await generate("service", "users-create", "post");

		expect(exists("src/users/users.module.ts")).toBe(false);
		expect(read("src/users/user.module.ts")).toContain(
			"createModule([CreateController])",
		);
	});

	it("ends each route with the resource's name, so siblings do not collide", async () => {
		await generate("service", "billing/invoice", "get");
		await generate("service", "billing/payment", "get");

		expect(read("src/billing/invoice.controller.ts")).toContain(
			`@controller("/billing/invoice")`,
		);
		expect(read("src/billing/payment.controller.ts")).toContain(
			`@controller("/billing/payment")`,
		);
		expect(read("src/billing/billing.module.ts")).toContain(
			"createModule([InvoiceController, PaymentController])",
		);
	});

	it("leaves app.ts alone when another module of the same name is listed", async () => {
		fs.writeFileSync(
			"src/app.ts",
			`import { UserModule } from "./users/user.module";\nexport const app = createApp([UserModule]);\n`,
		);
		const before = read("src/app.ts");
		await generate("service", "user-create", "post");

		expect(read("src/app.ts")).toBe(before);
		expect(exists("src/user/user.module.ts")).toBe(true);
	});

	it("leaves an app.ts it cannot read alone", async () => {
		fs.writeFileSync("src/app.ts", `export const app = build(modules);\n`);
		await generate("service", "user-create", "post");
		expect(read("src/app.ts")).toBe(`export const app = build(modules);\n`);
	});
});

describe("a use case and g service", () => {
	it("g service writes none, and its last line names the command that does", async () => {
		const printed = jest
			.spyOn(process.stdout, "write")
			.mockReturnValue(true);
		await generate("service", "user-create", "post");
		const lines = printed.mock.calls.map(([text]) => String(text));
		expect(lines.filter((line) => /use case/i.test(line))).toHaveLength(1);
		expect(lines[lines.length - 1]).toContain(
			"expressots g usecase user-create",
		);
		printed.mockRestore();

		await generate("usecase", "user-create");
		expect(read("src/user/create/create.usecase.ts")).toContain(
			"class CreateUseCase",
		);
	});

	// As `g service` of 4.6 wrote it.
	const OLD: Record<string, string> = {
		"create.controller.ts": `import { POST, StatusCode, controller, inject } from "@expressots/core/next";
import { CreateUseCase } from "./create.usecase";

@controller("/user/create")
export class CreateController {
    private readonly create = inject(CreateUseCase);

    @POST("/", { status: StatusCode.Created })
    execute(): { message: string } {
        return this.create.execute();
    }
}
`,
		"create.usecase.ts": `import { provideSingleton } from "@expressots/core/next";

@provideSingleton()
export class CreateUseCase {
    execute(): { message: string } {
        return { message: "Create" };
    }
}
`,
	};

	it("adds a route to a feature that has use cases, and leaves them alone", async () => {
		fs.mkdirSync("src/user/create", { recursive: true });
		for (const [file, source] of Object.entries(OLD))
			fs.writeFileSync(`src/user/create/${file}`, source);
		fs.writeFileSync(
			"src/user/user.module.ts",
			`import { createModule } from "@expressots/core/next";\nimport { CreateController } from "./create/create.controller";\n\nexport const UserModule = createModule([CreateController]);\n`,
		);
		await generate("service", "user-list", "get");
		await generate("service", "invoice-create", "post");
		await generate("usecase", "invoice-create");

		expect(read("src/user/user.module.ts")).toContain(
			"createModule([CreateController, ListController])",
		);
		for (const [file, source] of Object.entries(OLD))
			expect(read(`src/user/create/${file}`)).toBe(source);
		// Both names of the old feature are taken.
		const base = "src/invoice/create/create";
		expect(read(`${base}.controller.ts`)).toContain(
			"class InvoiceCreateController",
		);
		expect(read(`${base}.usecase.ts`)).toContain(
			"class InvoiceCreateUseCase",
		);
	});

	it("a use case alone does not take the controller's name", async () => {
		await generate("usecase", "user/list");
		await generate("service", "invoice/list");
		expect(read("src/invoice/list.controller.ts")).toContain(
			"class ListController",
		);
	});
});

describe("a class name the project has already", () => {
	it("gets the feature in front, in every file of the service", async () => {
		await generate("service", "user-create", "post");
		await generate("service", "invoice-create", "post");

		// The first keeps the short name.
		expect(read("src/user/create/create.controller.ts")).toContain(
			"class CreateController",
		);
		const base = "src/invoice/create/create";
		expect(read(`${base}.controller.ts`)).toContain(
			`@controller("/invoice/create")\nexport class InvoiceCreateController {`,
		);
		expect(read(`${base}.dto.ts`)).toContain("InvoiceCreateRequestSchema");
		expect(read("src/invoice/invoice.module.ts")).toBe(
			`import { createModule } from "@expressots/core/next";\nimport { InvoiceCreateController } from "./create/create.controller";\n\nexport const InvoiceModule = createModule([InvoiceCreateController]);\n`,
		);
	});

	it.each([
		[
			"controller",
			"user-create",
			"invoice-create",
			"InvoiceCreateController",
		],
		[
			"controller",
			"user/create",
			"invoice/create/",
			"InvoiceCreateController",
		],
		["usecase", "user/create", "invoice/create", "InvoiceCreateUseCase"],
		["dto", "user-create", "invoice-create", "InvoiceCreateRequestSchema"],
		["provider", "mail/client", "sms/client", "SmsClientProvider"],
		["guard", "user/owner", "invoice/owner", "invoiceOwnerGuard"],
		["controller", "a/x/create", "b/x/create", "XCreateController"],
	])("g %s: %s, then %s", async (schematic, first, second, name) => {
		const source = (): string =>
			fs
				.readdirSync("src", { recursive: true, encoding: "utf8" })
				.filter((file) => file.endsWith(`.${schematic}.ts`))
				.map((file) => read(path.join("src", file)))
				.join("\n");
		await generate(schematic, first);
		expect(source()).not.toContain(name);
		await generate(schematic, second);
		expect(source()).toMatch(new RegExp(`(class|const) ${name}\\b`));
	});

	it("goes further up while the name is still taken", async () => {
		await generate("controller", "create");
		await generate("controller", "a/x/create");
		await generate("controller", "b/x/create");
		expect(read("src/b/x/create.controller.ts")).toContain(
			"class BXCreateController",
		);
	});

	it("does not count a test", async () => {
		fs.writeFileSync("src/a.spec.ts", "class CreateController {}");
		await generate("controller", "user-create");
		expect(read("src/user/create/create.controller.ts")).toContain(
			"class CreateController",
		);
	});
});

describe("single-file schematics in a v5 project", () => {
	it("writes each in v5 code", async () => {
		await generate("service", "order", "get");
		await generate("controller", "order/status");
		await generate("usecase", "order/archive");
		await generate("dto", "order/filter");
		await generate("provider", "cache");
		await generate("entity", "invoice");
		await generate("module", "shipping");
		await generate("interceptor", "audit");
		await generate("event", "order-placed");
		await generate("handler", "order-placed", "get", {
			event: "OrderPlaced",
			priority: 5,
		});
		await generate("guard", "owner");

		expect({
			controller: read("src/order/status.controller.ts"),
			usecase: read("src/order/archive.usecase.ts"),
			dto: read("src/order/filter.dto.ts"),
			provider: read("src/providers/cache.provider.ts"),
			entity: read("src/entities/invoice.entity.ts"),
			module: read("src/shipping/shipping.module.ts"),
			interceptor: read("src/interceptors/audit.interceptor.ts"),
			event: read("src/events/order-placed.event.ts"),
			handler: read("src/events/order-placed.handler.ts"),
			guard: read("src/guards/owner.guard.ts"),
		}).toMatchSnapshot();

		// A controller is added to the module beside it.
		expect(read("src/order/order.module.ts")).toContain(
			"createModule([OrderController, StatusController])",
		);
		// The handler imports the event where it is.
		expect(read("src/events/order-placed.handler.ts")).toContain(
			`import { OrderPlaced } from "./order-placed.event";`,
		);
	});

	it.each([
		["middleware", "a route's own { middleware }"],
		["config", "defineEnv() schema in src/env.ts"],
	])(
		"refuses %s, says what to use, and writes nothing",
		async (schematic, instead) => {
			const printed = jest
				.spyOn(process.stderr, "write")
				.mockReturnValue(true);
			const exit = jest.spyOn(process, "exit").mockImplementation((() => {
				throw new Error("exit");
			}) as never);
			await expect(generate(schematic, "thing")).rejects.toThrow("exit");
			expect(exit).toHaveBeenCalledWith(1);
			expect(printed.mock.calls.join(" ")).toContain(instead);
			expect(fs.readdirSync("src").sort()).toEqual([
				"app.module.ts",
				"app.ts",
			]);
		},
	);
});

describe("what g writes compiles", () => {
	it("type-checks every schematic and route against @expressots/core/next", async () => {
		await generate("service", "user-create", "post");
		for (const method of ["get", "put", "patch", "delete"]) {
			await generate("service", `order-${method}`, method);
		}
		await generate("service", "invoice-create", "post");
		await generate("service", "billing/invoice", "get");
		await generate("controller", "billing/status");
		await generate("usecase", "billing/archive");
		await generate("dto", "billing/filter");
		await generate("provider", "cache");
		await generate("entity", "invoice");
		await generate("module", "shipping");
		await generate("interceptor", "audit");
		await generate("event", "order-placed");
		await generate("handler", "order-placed", "get", {
			event: "OrderPlaced",
		});
		await generate("guard", "owner");

		fs.writeFileSync(
			"tsconfig.json",
			JSON.stringify({
				compilerOptions: {
					target: "ES2022",
					lib: ["ES2022", "DOM"],
					module: "node16",
					moduleResolution: "node16",
					strict: true,
					skipLibCheck: true,
					noEmit: true,
					types: [],
					baseUrl: ".",
					paths: {
						"@expressots/core": [path.join(CORE, "src/index.ts")],
						"@expressots/core/next": [
							path.join(CORE, "src/next/index.ts"),
						],
						zod: [path.join(CORE, "node_modules/zod")],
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
				"tsconfig.json",
			],
			{ encoding: "utf8" },
		);
		expect(tsc.stdout + tsc.stderr).toBe("");
		expect(tsc.status).toBe(0);
	}, 120_000);
});
