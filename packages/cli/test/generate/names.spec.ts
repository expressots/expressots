/**
 * Names `expressots generate` cannot make a class or a file of: it says so
 * and writes nothing. In every layout, for every schematic.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";

const loadConfigMock = jest.fn();
jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => loadConfigMock() },
}));

import { createTemplate } from "../../src/generate/form";

const BOTH = [
	"service",
	"controller",
	"usecase",
	"dto",
	"provider",
	"entity",
	"module",
	"interceptor",
	"event",
	"handler",
	"guard",
];
const LAYOUTS = {
	v5: { opinionated: true, preview: "v5", schematics: BOTH },
	"v4, opinionated": {
		opinionated: true,
		schematics: [...BOTH, "middleware", "config"],
	},
	"v4, without a layout": {
		opinionated: false,
		schematics: [...BOTH, "middleware", "config"],
	},
};
type Layout = keyof typeof LAYOUTS;
const EVERY = Object.entries(LAYOUTS).flatMap(([layout, { schematics }]) =>
	schematics.map((schematic) => [layout as Layout, schematic] as const),
);

let before: string;
let dir: string;

beforeEach(() => {
	before = process.cwd();
	dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-names-"));
	process.chdir(dir);
	for (const method of ["log", "warn", "error"] as const)
		jest.spyOn(console, method).mockImplementation(() => undefined);
	for (const stream of [process.stdout, process.stderr])
		jest.spyOn(stream, "write").mockReturnValue(true);
	jest.spyOn(process, "exit").mockImplementation((code) => {
		throw new Error(`exit ${code}`);
	});
});
afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(before);
	fs.rmSync(dir, { recursive: true, force: true });
});

const sources = (): Array<string> =>
	fs
		.readdirSync("src", { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".ts"));

/** Generate in a new project, and give what was said when it was refused. */
async function generate(
	layout: Layout,
	schematic: string,
	target: string,
	{
		config: more,
		...extra
	}: {
		event?: string;
		method?: string;
		priority?: number;
		config?: { scaffoldPattern?: string };
	} = {},
): Promise<string | undefined> {
	const { schematics: _, ...config } = LAYOUTS[layout];
	loadConfigMock.mockResolvedValue({
		sourceRoot: "src",
		scaffoldPattern: "kebab-case",
		...config,
		...more,
	});
	fs.rmSync("src", { recursive: true, force: true });
	fs.mkdirSync("src");
	fs.writeFileSync("tsconfig.json", "{}");
	fs.writeFileSync(
		"package.json",
		`{"dependencies":{"@expressots/adapter-express":"^5.0.0"}}`,
	);
	if (layout !== "v5")
		fs.writeFileSync(
			"src/app.ts",
			`export class App extends AppExpress {\n    private container = this.configContainer([]);\n}\n`,
		);
	try {
		await createTemplate({
			schematic,
			path: target,
			method: "get",
			...extra,
		});
		return undefined;
	} catch (error) {
		return (error as Error).message;
	}
}

function expectToParse(): void {
	const written = sources();
	expect(written).not.toEqual([]);
	for (const file of written) {
		const { diagnostics } = ts.transpileModule(
			fs.readFileSync(path.join("src", file), "utf8"),
			{
				reportDiagnostics: true,
				compilerOptions: { experimentalDecorators: true },
			},
		);
		expect([file, diagnostics?.map((one) => one.messageText)]).toEqual([
			file,
			[],
		]);
	}
}

describe.each(EVERY)("%s: g %s", (layout, schematic) => {
	it.each([
		"1users",
		"2fa",
		"user/2fa",
		"user.profile",
		"my user",
		"us'er",
		"us!er",
		"billing\\invoice",
		'a"b/user',
		"--",
		".",
	])("refuses %j or writes valid files", async (target) => {
		const said = await generate(layout, schematic, target);
		if (said === undefined) {
			// A module is named by its folder: `user/2fa` is UserModule.
			expect(schematic).toBe("module");
			return expectToParse();
		}
		expect(sources()).toEqual(layout === "v5" ? [] : ["app.ts"]);
		expect(said).toContain(`"${target}"`);
		expect(said).toContain("Nothing was written.");
		expect(said).toContain("starts with a letter");
		const [, fixed] =
			/\n {2}Fix: expressots g \S+ (\S+)(?: get)?$/.exec(said) ?? [];
		expect(fixed).toBeDefined();
		// The name it gives does work.
		expect(await generate(layout, schematic, fixed)).toBeUndefined();
		expectToParse();
	});

	it.each([
		"user",
		"user1",
		"userCreate",
		"user-create",
		"user_create",
		"UserCreate",
		"user/create",
		"user/",
		"billing/invoice/create",
		"über",
	])("takes %j", async (target) => {
		expect(await generate(layout, schematic, target)).toBeUndefined();
		expectToParse();
	});
});

describe("the folders of a name", () => {
	it.each(["v1.0/user", "./user", "1users/create", "a/./user"])(
		"%s stays valid where no class is named after the folder",
		async (target) => {
			for (const layout of Object.keys(LAYOUTS) as Array<Layout>) {
				expect(
					await generate(layout, "provider", target),
				).toBeUndefined();
				expectToParse();
			}
		},
	);

	it("v1.0/user is refused for a service, whose module is V1.0Module", async () => {
		expect(await generate("v5", "service", "v1.0/user")).toBe(
			`"v1.0/user" cannot be a name: V1.0Module is no valid name in TypeScript. Nothing was written.
  Why: A name starts with a letter and has only letters, digits, "-" and "_". Folders go in front, with "/".
  Fix: expressots g service v1-0/user get`,
		);
	});

	it("the part after the first word of a service is a class too", async () => {
		expect(await generate("v5", "service", "user-2fa")).toContain(
			"Fix: expressots g service user2fa get",
		);
	});
});

describe("--event", () => {
	it.each(Object.keys(LAYOUTS) as Array<Layout>)(
		"%s: refuses one that is no class name",
		async (layout) => {
			const said = await generate(layout, "handler", "send-mail", {
				event: "1order.placed",
			});
			expect(said).toContain(`"1order.placed" cannot be`);
			expect(said).toContain("Nothing was written.");
			expect(said).toContain("Fix: --event order-placed");
			expect(sources()).toEqual(layout === "v5" ? [] : ["app.ts"]);
		},
	);
});

describe("the priority of a handler", () => {
	const handler = async (
		layout: Layout,
		priority?: number,
	): Promise<string> => {
		await generate(layout, "handler", "send-mail", {
			event: "OrderPlaced",
			...(priority === undefined ? {} : { priority }),
		});
		const [file] = sources().filter((one) => one.includes("handler"));
		return fs.readFileSync(path.join("src", file), "utf8");
	};

	it.each([
		["v5", undefined, "@onEvent(OrderPlaced)\n"],
		["v5", 0, "@onEvent(OrderPlaced)\n"],
		["v5", 10, "@onEvent(OrderPlaced, { priority: 10 })\n"],
		["v4, opinionated", undefined, "@OnEvent(OrderPlacedEvent)\n"],
		["v4, opinionated", 100, "@OnEvent(OrderPlacedEvent)\n"],
		[
			"v4, opinionated",
			10,
			"@OnEvent(OrderPlacedEvent, { priority: 10 })\n",
		],
		["v4, without a layout", undefined, "@OnEvent(OrderPlacedEvent)\n"],
		[
			"v4, without a layout",
			5,
			"@OnEvent(OrderPlacedEvent, { priority: 5 })\n",
		],
	] as const)("%s, --priority %s: %s", async (layout, priority, line) => {
		const code = await handler(layout, priority);
		expect(code).toContain(line);
		if (!line.includes("priority")) expect(code).not.toMatch(/priority/i);
		expectToParse();
	});
});

describe.each(Object.keys(LAYOUTS) as Array<Layout>)("%s", (layout) => {
	it.each([
		["snake_case", `The scaffoldPattern "snake_case" of`],
		[undefined, "has no scaffoldPattern"],
	])("refuses the scaffoldPattern %j", async (scaffoldPattern, said) => {
		const answer = await generate(layout, "service", "user", {
			config: { scaffoldPattern },
		});
		expect(answer).toContain(said);
		expect(answer).toContain(
			'"lowercase", "kebab-case", "PascalCase", "camelCase"',
		);
		expect(sources()).toEqual(layout === "v5" ? [] : ["app.ts"]);
	});

	it.each([NaN, Infinity, [1, 2] as unknown as number])(
		"refuses the priority %j",
		async (priority) => {
			expect(
				await generate(layout, "handler", "mail", { priority }),
			).toContain("--priority takes one number. Nothing was written.");
			expect(sources()).toEqual(layout === "v5" ? [] : ["app.ts"]);
		},
	);

	it("asks nobody whether to overwrite where there is no terminal", async () => {
		const { isTTY } = process.stdin;
		process.stdin.isTTY = false;
		try {
			await generate(layout, "dto", "user");
			const [file] = sources().filter((one) => one !== "app.ts");
			const others = sources();
			fs.writeFileSync(path.join("src", file), "// mine\n");
			const said = await createTemplate({
				schematic: "dto",
				path: "user",
				method: "get",
			}).catch((error: Error) => error.message);
			expect(said).toContain(
				`${file} exists already. Nothing was written.`,
			);
			expect(fs.readFileSync(path.join("src", file), "utf8")).toBe(
				"// mine\n",
			);
			expect(sources()).toEqual(others);
		} finally {
			process.stdin.isTTY = isTTY;
		}
	});
});
