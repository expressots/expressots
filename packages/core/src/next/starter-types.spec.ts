// The starter compiles against this source: a type that is stricter than
// before must not refuse a handler of it. What `expressots generate` writes is
// type-checked by packages/cli/test/generate/v5-generate.spec.ts.

import { spawnSync } from "../../../../scripts/test-support/child-process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CORE = join(__dirname, "../..");
const STARTER = join(CORE, "../../templates/v5-preview");

describe("the starter", () => {
  it("compiles, where a returned error is refused", () => {
    const dir = mkdtempSync(join(tmpdir(), "starter-types-"));
    try {
      // Shows that the compiler looks at the handlers with these types.
      writeFileSync(
        join(dir, "returned.ts"),
        `import { AppError, GET, controller } from "@expressots/core";
@controller("/returned")
export class Returned {
  // @ts-expect-error this returns an error
  @GET("/") read() { return new AppError("no", 404); }
}`,
      );
      writeFileSync(
        join(dir, "tsconfig.json"),
        JSON.stringify({
          extends: join(STARTER, "tsconfig.json"),
          compilerOptions: {
            noEmit: true,
            typeRoots: [join(CORE, "node_modules/@types")],
            baseUrl: dir,
            paths: {
              "@expressots/core": [join(CORE, "src/index.ts")],
              "@expressots/core/testing": [join(CORE, "src/testing/index.ts")],
              "@expressots/micro/node": [
                join(CORE, "node_modules/@expressots/micro/lib/cjs/types/node"),
              ],
              zod: [join(CORE, "node_modules/zod")],
            },
          },
          include: ["src", "test"]
            .map((folder) => join(STARTER, folder, "**/*.ts"))
            .concat(join(dir, "returned.ts")),
        }),
      );
      const tsc = join(CORE, "node_modules/typescript/bin/tsc");
      const { status, stdout } = spawnSync(process.execPath, [tsc, "-p", dir], {
        encoding: "utf8",
      });
      expect({ status, stdout }).toEqual({ status: 0, stdout: "" });
    } finally {
      rmSync(dir, { recursive: true });
    }
  }, 120_000);
});
