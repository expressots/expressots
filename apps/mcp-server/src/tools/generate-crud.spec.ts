import { describe, it, expect } from "vitest";
import { generateCrud } from "./generate-crud.js";

describe("generateCrud", () => {
  it("generates dto, usecase, controller, module, and test files by default", () => {
    const result = generateCrud({ entity: "userProfile" });

    expect(result.files.map((f) => f.path)).toEqual([
      "src/useCases/user-profile/user-profile.dto.ts",
      "src/useCases/user-profile/user-profile.usecase.ts",
      "src/useCases/user-profile/user-profile.controller.ts",
      "src/useCases/user-profile/user-profile.module.ts",
      "test/user-profile.controller.spec.ts",
    ]);
    expect(result.files.every((f) => f.action === "create")).toBe(true);
    expect(result.summary).toBe(
      "Generated CRUD for UserProfile: 5 files created",
    );
  });

  it("derives the base path from the pluralized entity name", () => {
    const { files } = generateCrud({ entity: "product" });
    const controller = files.find((f) => f.path.endsWith(".controller.ts"))!;

    expect(controller.content).toContain('@controller("/products")');
    expect(controller.content).toContain("export class ProductController");
  });

  it("honors an explicit basePath and outputDir", () => {
    const { files } = generateCrud({
      entity: "invoice",
      basePath: "/api/v2/invoices",
      outputDir: "app",
    });
    const controller = files.find((f) => f.path.endsWith(".controller.ts"))!;

    expect(controller.path).toBe("app/useCases/invoice/invoice.controller.ts");
    expect(controller.content).toContain('@controller("/api/v2/invoices")');
  });

  it("skips the test when disabled", () => {
    const { files, summary } = generateCrud({
      entity: "note",
      withTests: false,
    });

    expect(files.map((f) => f.path)).toEqual([
      "src/useCases/note/note.dto.ts",
      "src/useCases/note/note.usecase.ts",
      "src/useCases/note/note.controller.ts",
      "src/useCases/note/note.module.ts",
    ]);
    expect(summary).toBe("Generated CRUD for Note: 4 files created");
  });

  it("validates every body, and says that the routes are open and the module is to be added", () => {
    const { files, nextSteps } = generateCrud({ entity: "task" });
    const controller = files.find((f) =>
      f.path.endsWith(".controller.ts"),
    )!.content;
    const steps = nextSteps!.map((step) => step.text).join("\n");

    expect(controller).toContain("@validatedBody(CreateTaskRequestSchema)");
    expect(controller).toContain("@validatedBody(UpdateTaskRequestSchema)");
    expect(controller).not.toContain("@body(");
    expect(steps).toContain("EXP4002");
    expect(steps).toContain("@RequireAuthentication()");
  });

  it.each(["../x", "a/b", "1st", 'a"b', ""])(
    "refuses the entity name %j",
    (entity) => {
      expect(() => generateCrud({ entity })).toThrow("cannot name a class");
    },
  );

  it("takes a base path with any slashes around it", () => {
    const basePath = `${"/".repeat(100_000)}api//notes//`;
    const controller = generateCrud({ entity: "note", basePath }).files[2];

    expect(controller.content).toContain('@controller("/api/notes")');
  });

  it("refuses a base path that is not a route", () => {
    expect(() => generateCrud({ entity: "note", basePath: '/a")b' })).toThrow(
      "is not a route path",
    );
  });
});
