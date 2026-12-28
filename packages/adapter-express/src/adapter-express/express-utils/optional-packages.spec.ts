// multer and the view engines, through the two builds that are published.
//
// Jest compiles the source to CommonJS, where `require` always exists. The ESM
// build has none, so only the build itself shows whether an application with
// `"type": "module"` gets the packages it installed. Needs `pnpm build`.

import { spawnSync } from "../../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

// Above the 120 s that spawnSync() gives a process.
jest.setTimeout(130_000);

/** The same packages, each failing as it loads. */
const BROKEN = {
  multer: 'throw new Error("broken multer");',
  ejs: 'throw new Error("broken ejs");',
  pug: 'throw new Error("broken pug");',
  hbs: 'throw new Error("broken hbs");',
};

/** Prints, as its last line, what an application gets from each package. */
const PROGRAM = `
  const loaded = await import(process.argv[2]);
  const adapter = loaded.default ?? loaded;
  const descriptor = { value() {} };
  adapter.FileUpload({ fieldName: "file" })({}, "upload", descriptor);
  const app = { set() {}, locals: {} };
  await adapter.setEngineEjs(app);
  await adapter.setEnginePug(app);
  await adapter.setEngineHandlebars(app);
  console.log("\\n" + JSON.stringify(globalThis.used ?? []));
`;

/** The packages, each noting that it was used. Fixed texts: no code is put together here. */
const WORKING = {
  multer: `module.exports = () => ({ single() { (globalThis.used ??= []).push("multer"); } });`,
  ejs: `(globalThis.used ??= []).push("ejs");`,
  pug: `(globalThis.used ??= []).push("pug");`,
  hbs: `exports.registerPartials = () => { (globalThis.used ??= []).push("hbs"); };`,
};

describe.each([
  ["ESM", "lib/esm/index.mjs"],
  ["CommonJS", "lib/cjs/index.js"],
])("optional packages in the %s build", (_build, entry) => {
  let folder: string;

  beforeEach(() => {
    folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "expressots-optional-")));
    fs.writeFileSync(path.join(folder, "app.mjs"), PROGRAM);
  });

  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  function install(name: string, code: string): void {
    const target = path.join(folder, "node_modules", name);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, "index.js"), code);
  }

  function start(): { packages: Array<string>; output: string } {
    const child = spawnSync(
      process.execPath,
      ["app.mjs", pathToFileURL(path.resolve(__dirname, "../../..", entry)).href],
      { cwd: folder, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } },
    );
    const output = child.stdout + child.stderr;
    if (child.status !== 0) throw new Error(output);
    return { packages: JSON.parse(child.stdout.trim().split("\n").pop() as string), output };
  }

  it("loads every package that is installed, and warns of none", () => {
    for (const [name, code] of Object.entries(WORKING)) install(name, code);

    const { packages, output } = start();

    expect(packages).toEqual(["multer", "ejs", "pug", "hbs"]);
    expect(output).not.toContain("installed");
  });

  it("says which packages are missing", () => {
    const { output } = start();

    for (const name of ["multer", "ejs", "pug", "hbs"])
      expect(output).toContain(`Package [${name}] not installed`);
  });

  it("does not call a package missing that is there and does not load", () => {
    for (const [name, code] of Object.entries(BROKEN)) install(name, code);

    const { output } = start();

    for (const name of ["multer", "ejs", "pug", "hbs"])
      expect(output).toMatch(
        new RegExp(`\\[${name}\\] is installed, but could not be loaded: .*broken ${name}`),
      );
    expect(output).not.toContain("not installed");
  });
});
