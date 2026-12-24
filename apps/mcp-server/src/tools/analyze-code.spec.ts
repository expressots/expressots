import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyzeCode } from "./analyze-code.js";
import { generateCrud } from "./generate-crud.js";

const TEMPLATE = path.resolve(
  import.meta.dirname,
  "../../../../templates/application/src",
);
let dir: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-analyze-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const analyze = (code: string) => {
  const file = path.join(dir, "code.ts");
  fs.writeFileSync(file, code);
  const { issues, suggestions } = analyzeCode(file);
  return { rules: issues.map((issue) => issue.rule), issues, suggestions };
};

describe("analyzeCode", () => {
  it.each(["app.controller.ts", "app.ts", "main.ts", "env.ts"])(
    "finds nothing in the template: %s",
    (file) => {
      const { issues, suggestions } = analyzeCode(path.join(TEMPLATE, file));
      expect([...issues, ...suggestions]).toEqual([]);
    },
  );

  it("finds no issue in what generate_crud writes", () => {
    for (const file of generateCrud({ entity: "product" }).files) {
      expect(analyze(file.content).issues, file.path).toEqual([]);
    }
  });

  it("gives no advice that the framework makes needless", () => {
    const { issues, suggestions } =
      analyze(`import { provide } from "@expressots/core";
@provide(OrderService)
export class OrderService {
    async one(id: string) {
        await start();
        await listen();
        return id.length > 20;
    }
}
`);
    // Not: @scope, try-catch, Promise.all, constants for numbers, return types, caching
    expect([issues, suggestions]).toEqual([[], []]);
  });

  it("points to the way of the framework", () => {
    const { issues } = analyze(`@controller("/orders")
export class OrderController {
    @Post("/")
    create(@body() order: Order, @response() res: Response) {
        console.log(order);
        if (!order.user) return res.status(401).send();
        if (!order.id) return res.status(409).send();
        return new OrderService().create(order);
    }
}
`);
    const message = (rule: string) =>
      issues.find((issue) => issue.rule === rule)?.message;

    expect(message("validate-body")).toContain("@validatedBody(Schema)");
    expect(message("no-console-log")).toContain("new Logger()");
    expect(message("use-guards")).toContain("@RequireAuthentication()");
    expect(message("use-error-handler")).toContain(
      "new AppError(message, 409)",
    );
    expect(message("prefer-di")).toContain("@inject(OrderService)");
  });

  it("knows an import that is used by its other name, or only as a type", () => {
    const { issues } = analyze(`import { A as B, type C, D } from "x";
export const b: C = B;
`);
    expect(issues.map((issue) => issue.message)).toEqual([
      "Potentially unused import: D",
    ]);
  });

  it("asks for @controller where a controller is declared, not where one is used", () => {
    expect(analyze("export class OrderController {}").rules).toEqual([
      "require-controller-decorator",
    ]);
    expect(analyze("class App { modules = [OrderController]; }").rules).toEqual(
      [],
    );
  });

  it("finds a secret and SQL built from a string", () => {
    const { rules } = analyze(
      'const secret = "abc";\ndb.query(`SELECT ${id}`);',
    );
    expect(rules).toEqual(["no-hardcoded-secrets", "no-sql-injection"]);
  });
});
