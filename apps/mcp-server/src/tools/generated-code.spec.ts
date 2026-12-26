/**
 * What the tools generate compiles under `strict` in a project made from
 * templates/application, with the packages of this checkout, and does what it
 * says: its own tests run, and so do the requests below.
 */

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GeneratedCode, GenerateTestOptions } from "../types/index.js";
import { addMiddleware } from "./add-middleware.js";
import { generateCrud } from "./generate-crud.js";
import { generateDto } from "./generate-dto.js";
import { generateTest } from "./generate-test.js";

const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const MODULES = [
  path.join(REPO, "packages/adapter-express/node_modules"),
  // What another package depends on: express-rate-limit.
  path.join(REPO, "node_modules/.pnpm/node_modules"),
];

let project: string;

const write = (file: string, content: string): void => {
  fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
  fs.writeFileSync(path.join(project, file), content);
};

/** Writes the files, as an agent would, and returns the code of the steps. */
const put = (result: GeneratedCode): string[] => {
  expect(result.files.length + (result.nextSteps?.length ?? 0)).toBeGreaterThan(
    0,
  );
  for (const file of result.files) write(file.path, file.content);
  return (result.nextSteps ?? []).flatMap((step) => step.code ?? []);
};

const link = (name: string, target: string): void => {
  const at = path.join(project, "node_modules", name);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at, "junction");
};

const run = (
  bin: string,
  args: string[],
  timeout = 0,
): Promise<{ code: number; output: string }> =>
  new Promise((resolve) => {
    const script = fs.realpathSync(path.join(project, "node_modules", bin));
    execFile(
      process.execPath,
      [script, ...args],
      {
        cwd: project,
        env: { ...process.env, JWT_SECRET: "x".repeat(32) },
        timeout,
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? 1 : 0, output: `${stdout}\n${stderr}` }),
    );
  });

/** Splits a step for src/app.ts into its imports and its calls. */
const CONFIGURE = /\/\/ in configureServices\(\).*\n/;

const ORDERS = `import { controller, Delete, Get, param } from "@expressots/adapter-express";
import { inject, RequireAuthentication, RequireRoles } from "@expressots/core";
import { ProductUseCase } from "./useCases/product/product.usecase";

@controller("/orders")
@RequireAuthentication()
export class OrdersController {
    @inject(ProductUseCase) private readonly products: ProductUseCase;

    @Get("/")
    list() {
        if (this.products) {
            return this.products.findAll();
        }
        return [];
    }

    @Delete("/:id")
    @RequireRoles("admin")
    remove(@param("id") id: string) {
        return void id;
    }
}
`;

const REQUESTS = `import { AppExpress, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { type AppContainer, CreateModule } from "@expressots/core";
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { App } from "../src/app";
import { SessionAuthProvider } from "../src/auth/session-auth.provider";
import { OrdersController } from "../src/orders.controller";
import { CreateUserSchema } from "../src/dtos/create-user.dto";
import type { UserViewDTO } from "../src/dtos/user-view.dto";

/** A provider whose verify() nobody wrote yet. */
class UnwrittenApp extends AppExpress {
    private readonly container: AppContainer = this.configContainer(
        [CreateModule([OrdersController])],
        { controllers: "listed" },
    );

    async configureServices(): Promise<void> {
        const di = this.container.Container;
        setupAuthorizationForExpress(di, {}, this.Middleware, SessionAuthProvider);
        this.Middleware.setErrorHandler({ problemJson: true });
    }
}

const get = (app: TestAppResult, path: string, headers: Record<string, string> = {}) => {
    const request = app.request.get(path);
    for (const [name, value] of Object.entries(headers)) request.set(name, value);
    return request.execute();
};

describe("the generated application", () => {
    let app: TestAppResult;
    let unwritten: TestAppResult;

    beforeAll(async () => {
        const options = { autoCleanup: false, shutdown: true };
        app = await createTestApp(App, options);
        unwritten = await createTestApp(UnwrittenApp, options);
    });
    afterAll(async () => {
        await app.cleanup();
        await unwritten.cleanup();
    });

    it("lets in a verified token of the Authorization header, and nothing else", async () => {
        const bearer = (token: string) => ({ Authorization: "Bearer " + token });
        expect((await get(app, "/api/orders", bearer("good"))).status).toBe(200);

        const decoded = Buffer.from(JSON.stringify({ id: "u1", roles: [] })).toString("base64");
        const refusals: Array<Record<string, string>> = [
            {},
            bearer("bad"),
            bearer(decoded),
            { Cookie: "token=good" },
        ];
        for (const headers of refusals) {
            const refused = await get(app, "/api/orders?token=good", headers);
            expect(refused.status).toBe(401);
            expect(refused.headers["www-authenticate"]).toBe("Bearer");
            expect(refused.headers["cache-control"]).toBe("no-store");
        }
    });

    it("refuses a role the token does not have", async () => {
        const request = app.request.delete("/api/orders/1");
        request.set("Authorization", "Bearer good");
        expect((await request.execute()).status).toBe(403);
    });

    it("refuses every token while verify() is not written, and says what to write", async () => {
        expect((await get(unwritten, "/orders")).status).toBe(401);
        const refused = await get(unwritten, "/orders", { Authorization: "Bearer good" });
        expect(refused.status).toBe(500);
        expect(refused.body.detail).toContain("Write SessionAuthProvider.verify()");
    });

    it("refuses every request while the custom middleware is not written", async () => {
        const refused = await get(app, "/api/tenants");
        expect(refused.status).toBe(500);
        expect(refused.body.detail).toContain("Write TenantMiddleware.use()");
    });

    it("limits the route that has a rate limit", async () => {
        const statuses: Array<number> = [];
        for (let i = 0; i < 3; i++) statuses.push((await get(app, "/api/sign-in")).status);
        expect(statuses).toEqual([200, 200, 429]);
    });
});

describe("the generated schema", () => {
    const user = {
        email: "a@example.com",
        code: "ab/12",
        age: 20,
        born: "2000-01-02T03:04:05Z",
        tags: [],
        "x-id": "1",
    };

    it("accepts what its fields say, and turns a date into a Date", () => {
        const parsed = CreateUserSchema.parse({ ...user, admin: true });
        expect(parsed).toEqual({ ...user, born: new Date(user.born) });
        const view: UserViewDTO = { when: parsed.born };
        expect(view.tags).toBeUndefined();
    });

    it.each([
        { email: "a" },
        { code: "AB/12" },
        { age: 151 },
        { born: "yesterday" },
        { born: null },
        { site: "javascript:0" },
        { "x-id": "" },
    ])("refuses %j", (wrong) => {
        expect(CreateUserSchema.safeParse({ ...user, ...wrong }).success).toBe(false);
    });
});
`;

/** Keeps the process open until its shutdown() runs. */
const TICKER = `import { type IBootstrap, type IShutdown, provideSingleton } from "@expressots/core";

@provideSingleton(TickerProvider)
export class TickerProvider implements IBootstrap, IShutdown {
    private timer?: NodeJS.Timeout;

    bootstrap(): void {
        this.timer = setInterval(() => undefined, 1000);
    }

    shutdown(): void {
        clearInterval(this.timer);
    }
}
`;

beforeAll(() => {
  if (!fs.existsSync(path.join(REPO, "packages/adapter-express/lib"))) {
    throw new Error(
      'Build the packages first: pnpm --filter "@expressots/adapter-express..." build',
    );
  }
  project = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "mcp-generated-")),
  );
  const template = path.join(REPO, "templates/application");
  for (const entry of [
    "src",
    "test",
    "tsconfig.json",
    "jest.config.ts",
    "package.json",
  ]) {
    fs.cpSync(path.join(template, entry), path.join(project, entry), {
      recursive: true,
    });
  }
  // As a v4 project has it: compat under core's name.
  link("@expressots/core", path.join(REPO, "packages/compat"));
  for (const name of ["shared", "adapter-express"]) {
    link(`@expressots/${name}`, path.join(REPO, "packages", name));
  }
  for (const name of [
    "@types/express",
    "@types/jest",
    "@types/node",
    "express",
    "express-rate-limit",
    "jest",
    "ts-jest",
    "ts-node",
    "typescript",
    "zod",
  ]) {
    const from = MODULES.map((dir) => path.join(dir, name)).find((dir) =>
      fs.existsSync(dir),
    );
    if (!from)
      throw new Error(
        `${name} is not installed: pnpm install --frozen-lockfile`,
      );
    link(name, fs.realpathSync(from));
  }
  // No package of this repository uses jsonwebtoken. This one accepts a token
  // only when the generated code asks for the checks it has to ask for.
  write(
    "node_modules/jsonwebtoken/index.js",
    `exports.verify = (token, secret, { algorithms, audience }) => {
      if (token === "good" && secret === process.env.JWT_SECRET && algorithms.join() === "HS256" && audience === "access")
        return { id: "u1", roles: ["user"] };
      throw new Error("invalid token");
    };`,
  );
  write(
    "node_modules/jsonwebtoken/index.d.ts",
    "export function verify(token: string, secret: string, options: { algorithms: Array<string>; audience: string }): unknown;",
  );

  put(generateCrud({ entity: "product" }, project));
  put(
    generateCrud(
      { entity: "order item", entityPlural: "order items" },
      project,
    ),
  );
  write("src/ticker.provider.ts", TICKER);
  put(
    generateDto({
      name: "CreateUser",
      fields: [
        {
          name: "email",
          type: "string",
          validation: { email: true, maxLength: 100 },
        },
        {
          name: "site",
          type: "string",
          required: false,
          validation: { url: true },
        },
        {
          name: "code",
          type: "string",
          validation: { pattern: "^[a-z]+/[0-9]{2}$", minLength: 5 },
        },
        { name: "age", type: "number", validation: { min: 0, max: 150 } },
        { name: "born", type: "date" },
        { name: "tags", type: "array" },
        { name: "meta", type: "object", required: false },
        { name: "active", type: "boolean", required: false },
        { name: "x-id", type: "string" },
      ],
    }),
  );
  put(
    generateDto({
      name: "UserView",
      validation: false,
      fields: [
        { name: "when", type: "date" },
        { name: "tags", type: "array", required: false },
      ],
    }),
  );
  put(addMiddleware({ type: "auth", options: { strategy: "session" } }));
  write("src/orders.controller.ts", ORDERS);

  // The controllers of the steps that name a route
  const [limited] = put(
    addMiddleware({
      type: "rate-limit",
      route: "/sign-in",
      options: { requests: 2 },
    }),
  );
  const [tenant] = put(
    addMiddleware({ type: "custom", name: "tenant", route: "/tenants" }),
  );
  const controller = (file: string, code: string, name: string): void =>
    write(
      file,
      `import { controller, Get } from "@expressots/adapter-express";
${code}
export class ${name} {
    @Get("/")
    list() {
        return [];
    }
}
`,
    );
  controller("src/sign-in/sign-in.controller.ts", limited, "SignInController");
  controller("src/tenant/tenant.controller.ts", tenant, "TenantController");

  // The steps for src/app.ts
  const [authImports, authCalls] = put(addMiddleware({ type: "auth" }))
    .find((code) => CONFIGURE.test(code))!
    .split(CONFIGURE);
  const [, security] = put(
    addMiddleware({
      type: "cors",
      options: { origin: ["https://app.example.com"], credentials: true },
    }),
  )[0].split(CONFIGURE);
  put(addMiddleware({ type: "custom", name: "audit" }));
  const [logger] = put(addMiddleware({ type: "logging" }));

  const app = fs.readFileSync(path.join(project, "src/app.ts"), "utf8");
  write(
    "src/app.ts",
    `import "./ticker.provider";
${authImports}
import { OrdersController } from "./orders.controller";
import { SignInController } from "./sign-in/sign-in.controller";
import { TenantController } from "./tenant/tenant.controller";
import { OrderItemModule } from "./useCases/order-item/order-item.module";
import { ProductModule } from "./useCases/product/product.module";
${app
  .replace(
    "CreateModule([AppController]),",
    `CreateModule([AppController, OrdersController, SignInController, TenantController]),
        ProductModule,
        OrderItemModule,`,
  )
  .replace(
    "// __MIDDLEWARE_PRESET_PLACEHOLDER__",
    `${authCalls}\n${security}\n${logger}`,
  )}`,
  );
  write("test/requests.spec.ts", REQUESTS);

  // The tests of generate_test, for what is there now
  const targets: Array<[string, Array<GenerateTestOptions["testType"]>]> = [
    ["src/app.controller.ts", ["unit", "integration", "e2e"]],
    ["src/orders.controller.ts", ["unit", "e2e"]],
    ["src/useCases/product/product.controller.ts", ["unit", "e2e"]],
    ["src/useCases/product/product.usecase.ts", ["unit", "integration"]],
    ["src/auth/jwt-auth.provider.ts", ["unit"]],
    ["src/middleware/audit.middleware.ts", ["unit"]],
  ];
  for (const [targetFile, types] of targets) {
    for (const testType of types) {
      const result = generateTest({ targetFile, testType }, project);
      expect(result.files).toHaveLength(1);
      put(result);
    }
  }
}, 60_000);

afterAll(() => {
  // The links go first, so that nothing is removed through one.
  for (const entry of fs.readdirSync(path.join(project, "node_modules"), {
    withFileTypes: true,
  })) {
    const at = path.join(project, "node_modules", entry.name);
    const links =
      entry.isDirectory() && entry.name.startsWith("@")
        ? fs.readdirSync(at).map((name) => path.join(at, name))
        : [at];
    for (const file of links)
      if (fs.lstatSync(file).isSymbolicLink()) fs.unlinkSync(file);
  }
  fs.rmSync(project, { recursive: true, force: true });
});

describe.concurrent(
  "generated code, in a project from templates/application",
  () => {
    it("compiles under strict", async ({ expect }) => {
      const { output } = await run("typescript/bin/tsc", [
        "--noEmit",
        "-p",
        ".",
      ]);
      expect(output.trim()).toBe("");
    }, 180_000);

    // Written out, because npm hides it: it hoists what others depend on.
    it("imports in its tests only packages the project declares", ({
      expect,
    }) => {
      const { dependencies, devDependencies } = JSON.parse(
        fs.readFileSync(path.join(project, "package.json"), "utf8"),
      );
      const declared = Object.keys({ ...dependencies, ...devDependencies });
      const undeclared = fs
        .readdirSync(path.join(project, "test"), {
          recursive: true,
          encoding: "utf8",
        })
        .filter((file) => file.endsWith(".ts"))
        .flatMap((file) =>
          [
            ...fs
              .readFileSync(path.join(project, "test", file), "utf8")
              .matchAll(/from "((?:@[^/"]+\/)?[^./"][^/"]*)/g),
          ]
            .filter(([, name]) => !declared.includes(name))
            .map(([, name]) => `${file} imports ${name}`),
        );
      expect(undeclared).toEqual([]);
    });

    it("passes its own tests, and answers as it says", async ({ expect }) => {
      // The template's jest.config.ts sets no limit; two workers fit in CI.
      const { code, output } = await run("jest/bin/jest.js", [
        "--maxWorkers=2",
      ]);
      expect(code, output).toBe(0);
      expect(output).toMatch(/Test Suites: 15 passed, 15 total/);
    }, 180_000);

    // In one process, which Jest does not end: an open timer would hold it.
    it("stops the application after its tests, so Jest ends by itself", async ({
      expect,
    }) => {
      const { code, output } = await run(
        "jest/bin/jest.js",
        [
          "--runInBand",
          "test/product.controller.spec.ts",
          "test/integration",
          "test/e2e/appcontroller",
        ],
        120_000,
      );
      expect(code, output).toBe(0);
      expect(output).toMatch(/Test Suites: 4 passed, 4 total/);
      expect(output).not.toContain("Jest did not exit");
    }, 180_000);
  },
);
