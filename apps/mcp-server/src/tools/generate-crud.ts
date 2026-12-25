/**
 * CRUD Generator Tool
 * Generates controller, use case, DTOs, module and tests for an entity
 */

import type {
  GenerateCrudOptions,
  GeneratedCode,
  GeneratedFile,
} from "../types/index.js";
import {
  TEST_PREFIX,
  toCamelCase,
  toKebabCase,
  toPascalCase,
} from "./names.js";
import { testAppOptions } from "./test-app-options.js";

/** Generate CRUD files for an entity of the project */
export function generateCrud(
  options: GenerateCrudOptions,
  projectRoot: string = process.cwd(),
): GeneratedCode {
  const {
    entity,
    entityPlural = entity + "s",
    withTests = true,
    basePath = `/${toKebabCase(entityPlural)}`,
    outputDir = "src",
  } = options;

  const pascal = toPascalCase(entity);
  const camel = toCamelCase(entity);
  const kebab = toKebabCase(entity);
  const route = `/${basePath.split("/").filter(Boolean).join("/")}`;
  if (!/^\/[\w\-./:]*$/.test(route)) {
    throw new Error(
      `"${basePath}" is not a route path. Write it as "/order-items".`,
    );
  }

  const dir = `${outputDir}/useCases/${kebab}`;
  const files: GeneratedFile[] = [
    { path: `${dir}/${kebab}.dto.ts`, content: dto(pascal), action: "create" },
    {
      path: `${dir}/${kebab}.usecase.ts`,
      content: useCase(pascal, camel, kebab),
      action: "create",
    },
    {
      path: `${dir}/${kebab}.controller.ts`,
      content: controller(pascal, camel, kebab, route),
      action: "create",
    },
    {
      path: `${dir}/${kebab}.module.ts`,
      content: module(pascal, kebab),
      action: "create",
    },
  ];
  if (withTests) {
    files.push({
      path: `test/${kebab}.controller.spec.ts`,
      content: controllerTest(
        pascal,
        route,
        outputDir,
        testAppOptions(projectRoot),
      ),
      action: "create",
    });
  }

  return {
    files,
    summary: `Generated CRUD for ${pascal}: ${files.length} files created`,
    nextSteps: [
      {
        text: `In ${outputDir}/app.ts, import ${pascal}Module and add it to configContainer(): the start is refused while no module lists the controller (EXP4002).`,
        code: `import { ${pascal}Module } from "./useCases/${kebab}/${kebab}.module";

private readonly container: AppContainer = this.configContainer([
    CreateModule([AppController]),
    ${pascal}Module,
]);`,
      },
      {
        text: 'configureServices() needs a body parser: applyPreset("api") has one, or call this.Middleware.parse(). Without it every body is refused.',
      },
      {
        text: `Anybody can call these routes. To ask for a signed-in caller, put @RequireAuthentication() from "@expressots/core" on ${pascal}Controller; add_middleware with type "auth" writes the provider it needs.`,
      },
      {
        text: `${pascal}UseCase keeps its data in memory, until the process stops. Replace the Map with your repository, and give findAll() a limit then.`,
      },
    ],
  };
}

function dto(pascal: string): string {
  return `import { z } from "zod";

/**
 * What the request bodies may contain. A body that breaks its schema is
 * answered with 400 before the handler runs, and properties the schema does
 * not list are removed.
 */
export const Create${pascal}RequestSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
});

export type Create${pascal}RequestDTO = z.infer<
    typeof Create${pascal}RequestSchema
>;

export const Update${pascal}RequestSchema =
    Create${pascal}RequestSchema.partial();

export type Update${pascal}RequestDTO = z.infer<
    typeof Update${pascal}RequestSchema
>;

export interface ${pascal}ResponseDTO {
    id: string;
    name: string;
    description?: string;
    createdAt: Date;
    updatedAt: Date;
}
`;
}

function useCase(pascal: string, camel: string, kebab: string): string {
  return `import { randomUUID } from "node:crypto";
import { AppError, provideSingleton, StatusCode } from "@expressots/core";
import type {
    Create${pascal}RequestDTO,
    ${pascal}ResponseDTO,
    Update${pascal}RequestDTO,
} from "./${kebab}.dto";

// A singleton, because it holds the data: @provide() makes one per request.
@provideSingleton(${pascal}UseCase)
export class ${pascal}UseCase {
    private readonly items = new Map<string, ${pascal}ResponseDTO>();

    create(data: Create${pascal}RequestDTO): ${pascal}ResponseDTO {
        const now = new Date();
        const ${camel}: ${pascal}ResponseDTO = {
            ...data,
            id: randomUUID(),
            createdAt: now,
            updatedAt: now,
        };
        this.items.set(${camel}.id, ${camel});
        return ${camel};
    }

    findAll(): Array<${pascal}ResponseDTO> {
        return [...this.items.values()];
    }

    findById(id: string): ${pascal}ResponseDTO {
        const ${camel} = this.items.get(id);
        if (!${camel}) {
            throw new AppError("${pascal} not found", StatusCode.NotFound);
        }
        return ${camel};
    }

    update(id: string, data: Update${pascal}RequestDTO): ${pascal}ResponseDTO {
        const ${camel}: ${pascal}ResponseDTO = {
            ...this.findById(id),
            ...data,
            updatedAt: new Date(),
        };
        this.items.set(id, ${camel});
        return ${camel};
    }

    delete(id: string): void {
        this.findById(id);
        this.items.delete(id);
    }
}
`;
}

function controller(
  pascal: string,
  camel: string,
  kebab: string,
  route: string,
): string {
  return `import {
    controller,
    Delete,
    Get,
    Http,
    param,
    Post,
    Put,
    validatedBody,
} from "@expressots/adapter-express";
import { inject, StatusCode } from "@expressots/core";
import {
    Create${pascal}RequestSchema,
    Update${pascal}RequestSchema,
    type Create${pascal}RequestDTO,
    type Update${pascal}RequestDTO,
} from "./${kebab}.dto";
import { ${pascal}UseCase } from "./${kebab}.usecase";

@controller("${route}")
export class ${pascal}Controller {
    constructor(
        @inject(${pascal}UseCase) private readonly ${camel}UseCase: ${pascal}UseCase,
    ) {}

    @Post("/")
    create(
        @validatedBody(Create${pascal}RequestSchema)
        data: Create${pascal}RequestDTO,
    ) {
        return this.${camel}UseCase.create(data);
    }

    @Get("/")
    findAll() {
        return this.${camel}UseCase.findAll();
    }

    @Get("/:id")
    findById(@param("id") id: string) {
        return this.${camel}UseCase.findById(id);
    }

    // A PUT answers 204 unless it says otherwise, and a 204 has no body.
    @Put("/:id")
    @Http(StatusCode.OK)
    update(
        @param("id") id: string,
        @validatedBody(Update${pascal}RequestSchema)
        data: Update${pascal}RequestDTO,
    ) {
        return this.${camel}UseCase.update(id, data);
    }

    @Delete("/:id")
    delete(@param("id") id: string) {
        this.${camel}UseCase.delete(id);
    }
}
`;
}

function module(pascal: string, kebab: string): string {
  return `import { type ContainerModule, CreateModule } from "@expressots/core";
import { ${pascal}Controller } from "./${kebab}.controller";

export const ${pascal}Module: ContainerModule = CreateModule([
    ${pascal}Controller,
]);
`;
}

function controllerTest(
  pascal: string,
  route: string,
  outputDir: string,
  appOptions: string,
): string {
  return `import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { App } from "../${outputDir}/app";

${TEST_PREFIX}
const ROUTE = \`\${PREFIX}${route}\`;

describe("${pascal}Controller", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, ${appOptions});
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    async function create(name: string): Promise<{ id: string }> {
        const response = await testApp.request
            .post(ROUTE)
            .send({ name })
            .expectStatus(201)
            .execute();
        return response.body;
    }

    it("creates one and returns it", async () => {
        const { id } = await create("First");

        const response = await testApp.request
            .get(\`\${ROUTE}/\${id}\`)
            .expectStatus(200)
            .execute();
        expect(response.body).toMatchObject({ id, name: "First" });
    });

    it("refuses a body without a name", async () => {
        await testApp.request.post(ROUTE).send({}).expectStatus(400).execute();
    });

    it("lists what was created", async () => {
        const { id } = await create("Listed");

        const response = await testApp.request
            .get(ROUTE)
            .expectStatus(200)
            .execute();
        expect(response.body).toEqual(
            expect.arrayContaining([expect.objectContaining({ id })]),
        );
    });

    it("updates the properties of the schema and no other", async () => {
        const { id } = await create("Before");

        const response = await testApp.request
            .put(\`\${ROUTE}/\${id}\`)
            .send({ name: "After", id: "another" })
            .expectStatus(200)
            .execute();
        expect(response.body).toMatchObject({ id, name: "After" });
    });

    it("deletes one", async () => {
        const { id } = await create("Deleted");

        await testApp.request
            .delete(\`\${ROUTE}/\${id}\`)
            .expectStatus(204)
            .execute();
        await testApp.request
            .get(\`\${ROUTE}/\${id}\`)
            .expectStatus(404)
            .execute();
    });
});
`;
}
