/* eslint-disable @typescript-eslint/no-explicit-any */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { HandlebarsAdapter } from "../adapters/handlebars-adapter";

it("has the partials when the application starts", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "partials-"));
  fs.writeFileSync(path.join(root, "head.hbs"), "HEAD");
  const partials: Record<string, string> = {};
  const adapter = Object.assign(new HandlebarsAdapter(), {
    logger: { info() {} },
    // As `hbs` does: it returns, reads the files and then calls back.
    resolvePackage: () => ({
      registerPartials: (folder: string, done?: () => void) =>
        fs.readFile(path.join(folder, "head.hbs"), "utf8", (_error, text) => {
          partials.head = text;
          done?.();
        }),
    }),
  });

  await adapter.setup({ set() {} } as any, { partialsDir: root });
  fs.rmSync(root, { recursive: true });

  expect(partials).toEqual({ head: "HEAD" });
});
