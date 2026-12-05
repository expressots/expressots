import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";

// This package compiles with strictNullChecks off, so its own specs cannot
// see a typing problem that only appears in a strict project. Most
// applications are strict: compile one that uses the bindings and expect no
// error.
describe("cloudflareBindings in a strict project", () => {
  it("accepts an optional binding of the right kind, and still rejects a wrong kind", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-bindings-strict-"));
    const source = path.resolve(__dirname, "cloudflare-bindings");
    const file = path.join(dir, "app.ts");
    fs.writeFileSync(
      file,
      [
        `import { cloudflareBindings } from ${JSON.stringify(source)};`,
        "interface Kv { getWithMetadata(key: string): Promise<unknown> }",
        "interface Queue { send(message: unknown): Promise<void>; sendBatch(messages: unknown[]): Promise<void> }",
        "interface Env { SETTINGS: Kv; CACHE?: Kv; JOBS: Queue }",
        "const bindings = cloudflareBindings<Env>();",
        'bindings.kv("SETTINGS");',
        'bindings.kv("CACHE");',
        'bindings.queue("JOBS");',
        "// @ts-expect-error a queue is not a KV namespace",
        'bindings.kv("JOBS");',
        "",
      ].join("\n"),
    );
    try {
      const program = ts.createProgram([file], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        types: [],
      });
      const errors = ts
        .getPreEmitDiagnostics(program)
        .filter((diagnostic) => diagnostic.file?.fileName === file)
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      expect(errors).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
