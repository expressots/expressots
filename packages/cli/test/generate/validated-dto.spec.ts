/**
 * What `expressots g service` and `expressots g dto` write for a request
 * body, for each validation library a project can have.
 *
 * A generated endpoint used to type its body with an empty interface,
 * which nothing can check at runtime. It now gets a schema in the
 * project's own library, named in `@validatedBody`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { render } from "mustache";
import {
	detectProjectValidator,
	unvalidatedBodyHint,
	validatorFlags,
	type ProjectValidator,
} from "../../src/generate/utils/validator";

const TEMPLATES = path.resolve(__dirname, "..", "..", "src", "generate", "templates");

function renderTpl(rel: string, validator: ProjectValidator, extra = {}): string {
	return render(readFileSync(path.join(TEMPLATES, rel), "utf8"), {
		className: "CreateUser",
		fileName: "create-user",
		route: "user/create",
		useCase: "createUser",
		method: "Post",
		...validatorFlags(validator),
		...extra,
	});
}

describe("detectProjectValidator", () => {
	let root: string;

	beforeAll(() => {
		root = mkdtempSync(path.join(tmpdir(), "expressots-validator-"));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function project(name: string, manifest: object | string): string {
		const dir = path.join(root, name);
		mkdirSync(dir, { recursive: true });
		writeFileSync(
			path.join(dir, "package.json"),
			typeof manifest === "string" ? manifest : JSON.stringify(manifest),
		);
		return dir;
	}

	it.each<[string, object, ProjectValidator]>([
		["zod in dependencies", { dependencies: { zod: "^4.0.0" } }, "zod"],
		["zod in devDependencies", { devDependencies: { zod: "^4.0.0" } }, "zod"],
		[
			"class-validator with class-transformer",
			{ dependencies: { "class-validator": "^0.15.0", "class-transformer": "^0.5.1" } },
			"class-validator",
		],
		["yup", { dependencies: { yup: "^1.7.0" } }, "yup"],
		["nothing", { dependencies: { express: "5.2.1" } }, "none"],
		["no dependency lists at all", {}, "none"],
	])("finds %s", (name, manifest, expected) => {
		expect(detectProjectValidator(project(name.replace(/\W+/g, "-"), manifest))).toBe(expected);
	});

	it("prefers zod when several libraries are installed", () => {
		const dir = project("several", {
			dependencies: {
				yup: "^1.7.0",
				"class-validator": "^0.15.0",
				"class-transformer": "^0.5.1",
				zod: "^4.0.0",
			},
		});

		expect(detectProjectValidator(dir)).toBe("zod");
	});

	// class-validator does not depend on class-transformer, and the
	// framework refuses a class with rules when it is missing (EXP3002).
	it("does not count class-validator without class-transformer", () => {
		const dir = project("half", { dependencies: { "class-validator": "^0.15.0" } });

		expect(detectProjectValidator(dir)).toBe("none");
	});

	it("reads the project's manifest from a folder inside the project", () => {
		const dir = project("nested", { dependencies: { zod: "^4.0.0" } });
		const inside = path.join(dir, "src", "useCases", "user");
		mkdirSync(inside, { recursive: true });

		expect(detectProjectValidator(inside)).toBe("zod");
	});

	it("names no library for a manifest it cannot read", () => {
		expect(detectProjectValidator(project("broken", "{ not json"))).toBe("none");
	});
});

describe("the request DTO", () => {
	it("is a zod schema with its type inferred from it", () => {
		const dto = renderTpl("opinionated/dto.tpl", "zod");

		expect(dto).toContain('import { z } from "zod";');
		expect(dto).toContain("export const CreateUserRequestSchema = z.object({});");
		expect(dto).toContain(
			"export type ICreateUserRequestDTO = z.infer<typeof CreateUserRequestSchema>;",
		);
		expect(dto).toContain("export interface ICreateUserResponseDTO {}");
		expect(dto).not.toContain("yup");
		expect(dto).not.toContain("class CreateUser");
	});

	it("is a yup schema with its type inferred from it", () => {
		const dto = renderTpl("opinionated/dto.tpl", "yup");

		expect(dto).toContain('import * as yup from "yup";');
		expect(dto).toContain("export const CreateUserRequestSchema = yup.object({});");
		expect(dto).toContain(
			"export type ICreateUserRequestDTO = yup.InferType<typeof CreateUserRequestSchema>;",
		);
	});

	it("is a class for class-validator, under the name use cases already import", () => {
		const dto = renderTpl("opinionated/dto.tpl", "class-validator");

		expect(dto).toContain("export class CreateUserRequestDTO {}");
		expect(dto).toContain("export type ICreateUserRequestDTO = CreateUserRequestDTO;");
		expect(dto).not.toContain("import");
	});

	it("is the interface it always was when the project has no library", () => {
		expect(renderTpl("opinionated/dto.tpl", "none")).toBe(
			"export interface ICreateUserRequestDTO {}\n\nexport interface ICreateUserResponseDTO {}\n",
		);
	});

	it("follows the schematic's name outside the opinionated layout", () => {
		const dto = renderTpl("nonopinionated/dto.tpl", "zod", { schematic: "Dto" });

		expect(dto).toContain("export const CreateUserRequestDtoSchema = z.object({});");
		expect(dto).toContain(
			"export type ICreateUserRequestDto = z.infer<typeof CreateUserRequestDtoSchema>;",
		);
		expect(dto).toContain("export interface ICreateUserResponseDto {}");
		expect(renderTpl("nonopinionated/dto.tpl", "none", { schematic: "Dto" })).toBe(
			"export interface ICreateUserRequestDto {}\n\nexport interface ICreateUserResponseDto {}\n",
		);
	});
});

describe.each([
	["post", "Post"],
	["put", "Put"],
	["patch", "Patch"],
])("the %s controller", (file, method) => {
	const tpl = `opinionated/controller-service-${file}.tpl`;

	it.each<ProjectValidator>(["zod", "yup"])("applies the %s schema to the body", (validator) => {
		const controller = renderTpl(tpl, validator, { method });

		expect(controller).toContain(
			`import { controller, ${method}, validatedBody } from "@expressots/adapter-express";`,
		);
		expect(controller).toContain("    CreateUserRequestSchema,\n");
		expect(controller).toContain(`    @${method}("/")`);
		expect(controller).toContain(
			"        @validatedBody(CreateUserRequestSchema)\n        payload: ICreateUserRequestDTO,",
		);
		expect(controller).not.toContain("@body()");
	});

	it("applies the class to the body for class-validator", () => {
		const controller = renderTpl(tpl, "class-validator", { method });

		expect(controller).toContain(
			'import { CreateUserRequestDTO } from "./create-user.dto";',
		);
		expect(controller).toContain(
			"        @validatedBody(CreateUserRequestDTO)\n        payload: CreateUserRequestDTO,",
		);
		expect(controller).not.toContain("@body()");
	});

	it("takes the body unchecked, as before, when the project has no library", () => {
		const controller = renderTpl(tpl, "none", { method });

		expect(controller).toContain(
			`import { body, controller, ${method} } from "@expressots/adapter-express";`,
		);
		expect(controller).toContain(
			"    execute(@body() payload: ICreateUserRequestDTO) {",
		);
		expect(controller).not.toContain("validatedBody");
	});

	it.each<ProjectValidator>(["zod", "yup", "class-validator", "none"])(
		"leaves no template tag or blank run behind for %s",
		(validator) => {
			const controller = renderTpl(tpl, validator, { method });

			expect(controller).not.toMatch(/\{\{|\}\}/);
			expect(controller).not.toMatch(/\n\n\n/);
			expect(controller.startsWith("import {")).toBe(true);
		},
	);
});

describe("unvalidatedBodyHint", () => {
	it("says how to get a checked body when the project has no library", () => {
		expect(unvalidatedBodyHint("none")).toContain("npm install zod");
		expect(unvalidatedBodyHint("none")).toContain("is not checked");
	});

	it.each<ProjectValidator>(["zod", "yup", "class-validator"])("has nothing to say for %s", (validator) => {
		expect(unvalidatedBodyHint(validator)).toBeUndefined();
	});
});
