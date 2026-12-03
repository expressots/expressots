import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { RouteScanner, blankComments } from "./route-scanner.js";
import type { AppStructure, RouteInfo } from "../types/index.js";

/**
 * The scanner reads `.ts` files from disk, so each test writes a fixture
 * controller into a throwaway temp src dir and runs a full scan against it.
 */
// The scanner names a controller after the first `class` in the file, so the
// controller is declared first; the DTO pre-pass scans the whole file and
// still registers the DTOs/schemas declared below it.
const FIXTURE = `
import { controller, Post, body, validatedBody } from '@expressots/adapter-express';
import { z } from 'zod';

@controller('/test')
export class TestController {
  @Post('/class')
  createClass(@body() dto: CreateClassDTO) {
    return dto;
  }

  @Post('/iface')
  createIface(@body() dto: IUserDto) {
    return dto;
  }

  @Post('/zod')
  createZod(@body(CreateZodSchema) dto: CreateZodInput) {
    return dto;
  }

  @Post('/validated')
  createValidated(@validatedBody(CreateClassDTO) dto: CreateClassDTO) {
    return dto;
  }
}

class CreateClassDTO {
  name: string;
  age: number;
}

interface IUserDto {
  email: string;
  active: boolean;
}

const CreateZodSchema = z.object({
  title: z.string(),
  count: z.number().int(),
  enabled: z.boolean().optional(),
});
`;

let tmpDir: string;
let routes: RouteInfo[];

function routeFor(suffix: string): RouteInfo | undefined {
  return routes.find((r) => r.path.endsWith(suffix));
}

describe("RouteScanner DTO discovery", () => {
  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "route-scanner-"));
    fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "src", "test.controller.ts"),
      FIXTURE,
      "utf-8",
    );

    const scanner = new RouteScanner(path.join(tmpDir, "src"));
    await scanner.scan();
    routes = scanner.getRoutes();
  });

  afterAll(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("discovers all four routes", () => {
    expect(
      routes.filter((r) => r.controller === "TestController"),
    ).toHaveLength(4);
  });

  it("builds a sample from a class DTO", () => {
    const route = routeFor("/class");
    expect(route?.bodyDto).toBe("CreateClassDTO");
    expect(route?.bodySample).toEqual({ name: "", age: 0 });
  });

  it("builds a sample from an interface DTO", () => {
    const route = routeFor("/iface");
    expect(route?.bodyDto).toBe("IUserDto");
    expect(route?.bodySample).toEqual({ email: "", active: false });
  });

  it("builds a sample from a Zod schema passed to @body(Schema)", () => {
    const route = routeFor("/zod");
    expect(route?.bodyDto).toBe("CreateZodSchema");
    expect(route?.bodySample).toEqual({ title: "", count: 0, enabled: false });
  });

  it("builds a sample from a schema passed to @validatedBody(Schema)", () => {
    const route = routeFor("/validated");
    expect(route?.bodyDto).toBe("CreateClassDTO");
    expect(route?.bodySample).toEqual({ name: "", age: 0 });
  });
});

/** Scan a project given as file contents, and remove it afterwards. */
async function scanProject(
  files: Record<string, string>,
): Promise<AppStructure> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scanner-setup-"));
  try {
    for (const [file, source] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), source);
    }
    return await new RouteScanner(path.join(dir, "src")).scan();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("blankComments", () => {
  it("turns comments into spaces and keeps every position and line", () => {
    const source = "a(); // one\n/* two\n   lines */ b();\n";
    const blanked = blankComments(source);

    expect(blanked).toBe("a();       \n      \n            b();\n");
    expect(blanked).toHaveLength(source.length);
  });

  it("leaves what looks like a comment inside a string", () => {
    const source =
      "const url = \"https://example.com/*not*/\"; const q = '//x'; const t = `/* y */`;";

    expect(blankComments(source)).toBe(source);
  });

  it("is not misled by an escaped quote in a string", () => {
    const source = 'const a = "say \\"hi\\" // still text"; // gone';

    expect(blankComments(source)).toBe(
      'const a = "say \\"hi\\" // still text";        ',
    );
  });

  it("blanks to the end when a block comment is never closed", () => {
    expect(blankComments("a(); /* open\nb();")).toBe("a();        \n    ");
  });
});

describe("RouteScanner: modules with no name", () => {
  it("finds none in a project that has none, and keeps named modules where they were", async () => {
    const structure = await scanProject({
      "src/user.module.ts": `
import { CreateModule } from "@expressots/core";
export const UserModule = CreateModule([UserController]);
`,
    });

    expect(structure.inlineModules).toEqual([]);
    expect(structure.modules.map((module) => module.name)).toEqual([
      "UserModule",
    ]);
    expect(structure.modules[0].line).toBe(3);
  });

  it("finds each one, on one line or over several, with the line it starts on", async () => {
    const structure = await scanProject({
      "src/app.ts": `
export class App extends AppExpress {
  private readonly container = this.configContainer([
    CreateModule([AppController]),
    CreateModule(
      [
        UserController,
        Infra.UserRepository,
      ],
      Scope.Request,
    ),
  ]);
}
`,
    });

    expect(
      structure.inlineModules?.map(({ line, members, inline, name }) => ({
        line,
        members,
        inline,
        name,
      })),
    ).toEqual([
      { name: "(inline)", inline: true, line: 4, members: ["AppController"] },
      {
        name: "(inline)",
        inline: true,
        line: 5,
        members: ["UserController", "UserRepository"],
      },
    ]);
    // None of them becomes a box on the Architecture Map.
    expect(structure.modules).toEqual([]);
  });

  it("does not count a named module twice, whatever follows its name", async () => {
    const structure = await scanProject({
      "src/modules.ts": `
export const A = CreateModule([One]);
const B: ContainerModule = CreateModule([Two]);
export default CreateModule([Three]);
`,
    });

    expect(structure.modules.map((module) => module.name).sort()).toEqual([
      "A",
      "B",
    ]);
    expect(structure.inlineModules?.map((module) => module.members)).toEqual([
      ["Three"],
    ]);
  });

  it("reports one that lists nothing, and ignores one whose list is never closed", async () => {
    const structure = await scanProject({
      "src/app.ts": "const container = configContainer([CreateModule([])]);\n",
      "src/broken.ts": "configContainer([CreateModule([Unfinished",
    });

    expect(structure.inlineModules?.map((module) => module.members)).toEqual([
      [],
    ]);
  });
});

describe("RouteScanner: middleware set up through the middleware service", () => {
  it("finds none in a project that sets none up", async () => {
    const structure = await scanProject({
      "src/app.ts": "export class App extends AppExpress {}\n",
    });

    expect(structure.configuredMiddleware).toEqual([]);
  });

  it("names each call after what it sets up", async () => {
    const structure = await scanProject({
      "src/app.ts": `
export class App extends AppExpress {
  async configureServices() {
    this.Middleware.parse();
    this.Middleware.security("strict");
    this.Middleware.compress({ level: 6 });
    this.Middleware.session({ secret: process.env.SECRET! });
    this.Middleware.static("public");
    this.Middleware.addValidation();
    this.Middleware.addContentNegotiation();
    this.Middleware.addHealthCheck({ path: "/health" });
    this.Middleware.addConditional({ when: isProd, use: limiter });
    this.Middleware.when(isProd, limiter);
    this.Middleware.applyPreset(presetName);
  }
}
`,
    });

    expect(
      structure.configuredMiddleware?.map(({ name, line, scope }) => [
        name,
        line,
        scope,
      ]),
    ).toEqual([
      ["parse", 4, "global"],
      ["security", 5, "global"],
      ["compress", 6, "global"],
      ["session", 7, "global"],
      ["static", 8, "global"],
      ["validation", 9, "global"],
      ["contentNegotiation", 10, "global"],
      ["healthCheck", 11, "global"],
      ["conditional", 12, "global"],
      ["limiter", 13, "global"],
      // A preset whose name is not written as a string is still a preset.
      ["preset", 14, "global"],
    ]);
  });

  it("leaves out calls that put nothing in front of a request", async () => {
    const structure = await scanProject({
      "src/app.ts": `
export class App extends AppExpress {
  async configureServices() {
    this.Middleware.optimize({ autoReorder: true });
    this.Middleware.enableProfiling();
    this.Middleware.viewMiddlewarePipeline();
    const upload = this.Middleware.upload({ dest: "uploads" });
    const names = this.Middleware.getRegisteredNames();
    Middleware.parse();
    middleware.parse();
  }
}
`,
    });

    expect(structure.configuredMiddleware).toEqual([]);
  });

  it("writes the call on one line, and shortens a long one", async () => {
    const structure = await scanProject({
      "src/app.ts": `
this.Middleware.security({
  headers: "helmet",
  cors: { origin: true },
});
this.Middleware.add(rateLimit({ windowMs: 900000, limit: 100, message: "${"x".repeat(200)}" }));
this.Middleware . parse ( { json: { limit: ")" } } );
`,
    });
    const calls =
      structure.configuredMiddleware?.map((item) => item.call) ?? [];

    expect(calls[0]).toBe(
      'Middleware.security({ headers: "helmet", cors: { origin: true }, })',
    );
    expect(calls[1]).toHaveLength(160);
    expect(calls[1].endsWith("...")).toBe(true);
    // A parenthesis inside a string does not end the call.
    expect(calls[2]).toBe('Middleware.parse({ json: { limit: ")" } })');
  });

  it("ignores a call that is never closed", async () => {
    const structure = await scanProject({
      "src/app.ts": "this.Middleware.parse({ json: true",
    });

    expect(structure.configuredMiddleware).toEqual([]);
  });

  it("reads each scan afresh", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scanner-rescan-"));
    try {
      fs.mkdirSync(path.join(dir, "src"));
      fs.writeFileSync(
        path.join(dir, "src", "app.ts"),
        "this.Middleware.parse();\nconst c = configContainer([CreateModule([A])]);\n",
      );
      const scanner = new RouteScanner(path.join(dir, "src"));
      await scanner.scan();
      const again = await scanner.scan();

      expect(again.configuredMiddleware).toHaveLength(1);
      expect(again.inlineModules).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("RouteScanner: applications built with micro()", () => {
  it("records where one is built, under whatever name the function was imported", async () => {
    const structure = await scanProject({
      "src/api.ts": `
import { micro, validateBody } from "@expressots/adapter-express";

export const app = micro({ logger: false });
app.get("/", () => "hello");
`,
      "src/second.ts": `
import { createMicroAPI as build } from "@expressots/adapter-express";

const api = build();
`,
    });

    expect(
      structure.functionApps
        ?.map(({ factory, line, filePath }) => ({
          factory,
          line,
          file: path.basename(filePath),
        }))
        .sort((a, b) => a.file.localeCompare(b.file)),
    ).toEqual([
      { factory: "micro", line: 4, file: "api.ts" },
      { factory: "createMicroAPI", line: 4, file: "second.ts" },
    ]);
  });

  it("does not take a function of the project's own, or a method, for the framework's", async () => {
    const structure = await scanProject({
      "src/own.ts": `
import { micro } from "./helpers";
const service = micro("payments");
`,
      "src/method.ts": `
import { controller } from "@expressots/adapter-express";
const size = units.micro(3);
// const app = micro();
`,
    });

    expect(structure.functionApps).toEqual([]);
  });
});
