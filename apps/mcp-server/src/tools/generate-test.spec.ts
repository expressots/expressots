import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { generateTest } from "./generate-test.js";

// generateTest reads the target file from disk, so write a small fixture
// class into a throwaway temp directory.
const FIXTURE = `
import { Clock } from "./clock";
import { Repo } from "./repo";

/** The class of the orders */
@provide(OrderService)
export class OrderService {
  @inject(Clock) private readonly clock: Clock;

  constructor(@inject(Repo) private repo: Repo) {}

  async createOrder(@body() input: unknown): Promise<unknown> {
    if (input) {
      this.save(input);
    }
    return input;
  }

  async listOrders() {
    return [];
  }

  private save(input: unknown) {}
}
`;

let tmpDir: string;
let targetFile: string;

const write = (file: string, content: string): string => {
  const at = path.join(tmpDir, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, content, "utf8");
  return at;
};

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-generate-test-"));
  targetFile = write("src/order.service.ts", FIXTURE);
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("generateTest", () => {
  it("generates a unit spec with a todo for each public method", () => {
    const result = generateTest({ targetFile, testType: "unit" });

    expect(result.files).toHaveLength(1);
    expect(result.files[0].path).toBe("test/orderservice.spec.ts");
    const content = result.files[0].content;
    expect(content).toContain('describe("OrderService"');
    expect(content.match(/it\.todo\(.*\)/g)).toEqual([
      'it.todo("createOrder()")',
      'it.todo("listOrders()")',
    ]);
    // Jest's globals: a project declares @types/jest, not @jest/globals.
    expect(content).not.toContain("@jest/globals");
    expect(result.summary).toBe(
      "Generated unit tests for OrderService: 1 to run, 2 it.todo to write",
    );
  });

  it("imports the class and its dependencies by their path from the test", () => {
    const unit = generateTest(
      { targetFile: "src/order.service.ts", testType: "unit" },
      tmpDir,
    );
    const integration = generateTest(
      {
        targetFile: "src/order.service.ts",
        testType: "integration",
        outputDir: "spec",
      },
      tmpDir,
    );

    expect(unit.files[0].content).toContain('from "../src/order.service";');
    // Injected into a property, so mockProvider() does not find it.
    expect(unit.files[0].content).toContain(
      'import { Clock } from "../src/clock";',
    );
    expect(unit.files[0].content).toContain("{ provide: Clock, useValue: {} }");
    expect(unit.files[0].content).not.toContain("provide: Repo,");
    expect(integration.files[0].path).toBe(
      "spec/integration/orderservice.integration.spec.ts",
    );
    expect(integration.files[0].content).toContain(
      'import { App } from "../../src/app";',
    );
  });

  it("requests the routes of a controller, and writes no e2e test for another class", () => {
    write(
      "src/order.controller.ts",
      `@controller("/orders")
export class OrderController {
    @Get("/") list() { return []; }

    @RequireRoles("admin")
    @Delete("/:id")
    remove(@param("id") id: string): void {}

    @Post("/")
    @Http(StatusCode.OK)
    async create(@validatedBody(OrderSchema) order: Order): Promise<Order> { return order; }

    @UseGuards(Office)
    @Get("/open")
    open() { return []; }

    @Get("/:id") one(@param("id") id: string) { return id; }
}
`,
    );
    const { files } = generateTest(
      { targetFile: "src/order.controller.ts", testType: "e2e" },
      tmpDir,
    );

    expect(files[0].path).toBe("test/e2e/ordercontroller.e2e.spec.ts");
    expect(files[0].content.match(/it(\.todo)?\(.*?"[,)]/g)).toEqual([
      'it("GET /orders answers 200",',
      'it("DELETE /orders/:id refuses a caller who is not signed in",',
      'it.todo("DELETE /orders/:id for a signed-in caller")',
      'it("POST /orders refuses a body that breaks its schema",',
      'it.todo("POST /orders with a body that satisfies its schema")',
      'it.todo("GET /orders/open refuses who its guard refuses")',
      'it.todo("GET /orders/:id")',
    ]);

    const service = generateTest({ targetFile, testType: "e2e" });
    expect(service.files).toEqual([]);
    expect(service.summary).toContain("has no routes");
  });

  it("returns an empty result when the target file cannot be read", () => {
    const missing = path.join(tmpDir, "does-not-exist.ts");
    const result = generateTest({ targetFile: missing, testType: "unit" });

    expect(result.files).toHaveLength(0);
    expect(result.summary).toBe(`Could not read file: ${missing}`);
  });

  it("returns an empty result when no class is found in the file", () => {
    const noClass = path.join(tmpDir, "no-class.ts");
    fs.writeFileSync(noClass, "export const x = 1;\n", "utf8");
    const result = generateTest({ targetFile: noClass, testType: "unit" });

    expect(result.files).toHaveLength(0);
    expect(result.summary).toBe(
      `Could not find an exported class in: ${noClass}`,
    );
  });
});
