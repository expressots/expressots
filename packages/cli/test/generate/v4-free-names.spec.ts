/**
 * v4's generators, where the project has the short class name already: the
 * feature goes in front, as in a v5 project. What they write when no name is
 * taken is in opinionated-sugar.spec.ts and the snapshots.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const loadConfigMock = jest.fn();
const printSuccessMock = jest.fn();

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => loadConfigMock() },
}));
jest.mock("../../src/utils/cli-ui", () => ({
	...jest.requireActual("../../src/utils/cli-ui"),
	printSuccess: (...args: Array<string>) => printSuccessMock(...args),
}));

import { createTemplate } from "../../src/generate/form";

const APP = `import { AppExpress } from "@expressots/adapter-express";

export class App extends AppExpress {
	protected configureServices(): void {
		this.configContainer([]);
	}
}
`;

// The first test that looks for a taken name loads TypeScript and upgrade's
// code, which takes a busy machine longer than Jest's own 5 seconds.
jest.setTimeout(60_000);

let originalCwd: string;
let tmpDir: string;

const setup = (
	opinionated: boolean,
	scaffoldSchematics?: Record<string, string>,
): void => {
	loadConfigMock.mockResolvedValue({
		sourceRoot: "src",
		opinionated,
		scaffoldPattern: "kebab-case",
		scaffoldSchematics,
	});
};
const generate = (schematic: string, target: string, method = "get") =>
	createTemplate({ schematic, path: target, method, event: "Paid" });
const read = (file: string): string => fs.readFileSync(file, "utf8");
/** Every class, constant, type and interface under src, sorted. */
const declared = (): Array<string> =>
	fs
		.readdirSync("src", { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".ts"))
		.flatMap((file) => [
			...read(path.join("src", file)).matchAll(
				/^export (?:class|const|type|interface) (\w+)/gm,
			),
		])
		.map((match) => match[1])
		.sort();

beforeEach(() => {
	printSuccessMock.mockReset();
	originalCwd = process.cwd();
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "v4-names-"));
	process.chdir(tmpDir);
	fs.mkdirSync("src");
	fs.writeFileSync("src/app.ts", APP);
	fs.writeFileSync(
		"package.json",
		`{"dependencies":{"zod":"4","@expressots/adapter-express":"^5.0.0"}}`,
	);
	fs.writeFileSync("tsconfig.json", `{"compilerOptions":{}}`);
});

afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("a class name a v4 project has already, opinionated", () => {
	beforeEach(() => setup(true));

	it("gets the feature in front, in every file of the service", async () => {
		await generate("service", "user-create", "post");
		expect(printSuccessMock).not.toHaveBeenCalledWith(
			expect.stringContaining("is taken"),
			expect.anything(),
		);
		await generate("service", "invoice-create", "post");
		expect(printSuccessMock).toHaveBeenCalledWith(
			"Create is taken in this project: the name is InvoiceCreate",
			"service",
		);

		const root = "src/useCases/invoice";
		const controller = read(`${root}/create/create.controller.ts`);
		expect(controller).toContain(
			`@controller("/invoice/create")\nexport class InvoiceCreateController {\n    @inject(InvoiceCreateUseCase) private invoiceCreateUseCase: InvoiceCreateUseCase;`,
		);
		expect(controller).toContain(
			`import { InvoiceCreateUseCase } from "./create.usecase";`,
		);
		expect(read(`${root}/create/create.usecase.ts`)).toContain(
			"execute(payload: IInvoiceCreateRequestDTO): IInvoiceCreateResponseDTO",
		);
		expect(read(`${root}/invoice.module.ts`)).toContain(
			`import { InvoiceCreateController } from "./create/create.controller";\n\nexport const InvoiceModule: ContainerModule = CreateModule([InvoiceCreateController]);`,
		);
		expect(read("src/useCases/user/create/create.controller.ts")).toContain(
			"class CreateController",
		);
		expect(new Set(declared()).size).toBe(declared().length);
	});

	it("is listed under its new name in a module that exists", async () => {
		await generate("service", "user-create", "post");
		await generate("service", "invoice-list");
		await generate("service", "invoice-create", "post");
		const module = read("src/useCases/invoice/invoice.module.ts");
		expect(module).toContain("[ListController, InvoiceCreateController]");
	});

	it.each([
		["controller", "user-list", "invoice-list", "InvoiceListController"],
		["usecase", "user/list", "invoice/list/", "InvoiceListUseCase"],
		["dto", "user-list", "invoice-list", "InvoiceListRequestSchema"],
		["provider", "mail/client", "sms/client", "SmsClientProvider"],
		["entity", "a/item", "b/item", "BItemEntity"],
		["middleware", "a/log", "b/log", "BLogMiddleware"],
		["interceptor", "a/log", "b/log", "BLogInterceptor"],
		["handler", "a/paid", "b/paid", "BPaidHandler"],
		["guard", "user/owner", "invoice/owner", "InvoiceOwnerGuard"],
	])("g %s: %s, then %s", async (schematic, first, second, name) => {
		await generate(schematic, first);
		expect(declared()).not.toContain(name);
		await generate(schematic, second);
		expect(declared()).toContain(name);
		expect(new Set(declared()).size).toBe(declared().length);
	});

	it("does not count a class that only a comment names", async () => {
		fs.writeFileSync(
			"src/a.ts",
			"/**\n * export class CreateController {}\n */\n// class CreateController\n",
		);
		await generate("controller", "user-create");
		expect(declared()).toEqual(["App", "CreateController"]);
	});

	it("counts one behind a decorator or a comment on its line", async () => {
		fs.writeFileSync(
			"src/a.ts",
			"/** The first. */ @provide(X) export class CreateController {}\n",
		);
		await generate("controller", "user-create");
		expect(declared()).toContain("UserCreateController");
	});
});

describe("a class name a v4 project has already, not opinionated", () => {
	it("gets the folder in front, in the module too, and the route is not the class name", async () => {
		setup(false);
		await generate("service", "user/list", "post");
		await generate("service", "invoice/list", "post");
		expect(read("src/user/list.controller.ts")).toContain(
			`@controller("/list")\nexport class ListController`,
		);
		expect(read("src/invoice/list.controller.ts")).toContain(
			`@controller("/invoice/list")\nexport class InvoiceListController`,
		);
		expect(read("src/invoice/list.module.ts")).toContain(
			"const InvoiceListModule",
		);
		expect(new Set(declared()).size).toBe(declared().length);
	});

	it("knows the names scaffoldSchematics gives", async () => {
		setup(false, { usecase: "case", provider: "service" });
		for (const schematic of ["usecase", "provider"]) {
			await generate(schematic, "a/item");
			await generate(schematic, "b/item");
		}
		expect(declared()).toEqual([
			"App",
			"BItemCase",
			"BItemService",
			"ItemCase",
			"ItemService",
		]);
	});
});
