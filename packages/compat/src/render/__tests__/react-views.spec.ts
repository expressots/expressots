/**
 * The view that the React adapter loads is the file of that very name. In a
 * process of its own, for each build: Jest has a way of its own to import.
 */
import { spawnSync } from "../../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

// Longer than the process that a test starts may take.
jest.setTimeout(150_000);

const LIB = path.join(__dirname, "../../../lib");
const windows = process.platform === "win32";

/** Names with a meaning in URLs, as those of files. Windows has no file with a `?`. */
const NAMES = [
  "what#now",
  "100%25",
  "%2e%2e%2fnote",
  ...(windows ? [] : ["what?now"]),
];
/** Names of no file. */
const MISSING = [
  "home.js?v=1",
  "home.js#top",
  "%68ome",
  "%2e%2e%2fother",
  "users%2Fprofile",
];

let root: string;

beforeAll(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "expressots-react-")),
  );
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  // Each says which file it is.
  const view = (file: string): void =>
    write(`${file}.js`, "module.exports = (props) => __filename + props.n;");
  // As much of React as the adapter calls.
  write(
    "node_modules/react/index.js",
    "exports.createElement = (type, props) => ({ type, props });",
  );
  write("node_modules/react-dom/index.js", "exports.version = '0';");
  write(
    "node_modules/react-dom/server.js",
    "exports.renderToString = (e) => e.type(e.props);",
  );
  for (const name of ["home", "users/profile", ...NAMES]) view(`views/${name}`);
  for (const name of ["note", "other"]) view(name);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** What `render()` gives for each name, twice, or `null` where it refuses. */
function render(
  build: "cjs" | "esm",
  environment: string,
  views: Array<string>,
): Array<unknown> {
  const adapter = path.join(LIB, build, "render/adapters/react-adapter.js");
  const script = `
    import(${JSON.stringify(pathToFileURL(adapter).href)}).then(async (module) => {
      const { ReactAdapter } = module.ReactAdapter ? module : module.default;
      const adapter = new ReactAdapter();
      adapter.logger = { info() {}, warn() {}, error() {} };
      await adapter.setup({ use() {}, set() {} }, { viewsDir: "views", ssr: { hydrate: false } });
      const results = [];
      for (const view of ${JSON.stringify([...views, ...views])})
        results.push(await adapter.render(view, { n: 1 }).catch(() => null));
      console.log("results=" + JSON.stringify(results));
    });`;
  const { stdout, stderr } = spawnSync(process.execPath, ["-e", script], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: environment },
  });
  const results = /^results=(.*)$/m.exec(stdout)?.[1];
  if (!results) throw new Error(stdout + stderr);
  return JSON.parse(results) as Array<unknown>;
}

describe.each([
  ["cjs", "production"],
  ["cjs", "development"],
  ["esm", "production"],
  ["esm", "development"],
] as const)("a React view, %s build in %s", (build, environment) => {
  it("is the file of that very name, whatever characters it has", () => {
    const views = ["home", "users/profile", ...NAMES];
    const texts = views.map((name) => path.join(root, "views", `${name}.js1`));
    expect(render(build, environment, views)).toEqual([...texts, ...texts]);
  });

  it("is refused where no file has that name", () => {
    expect(new Set(render(build, environment, MISSING))).toEqual(
      new Set([null]),
    );
  });
});

/** What a view shows after each change, in a process of its own. */
function changes(build: "cjs" | "esm", kind: "commonjs" | "module"): unknown {
  const folder = path.join(root, `changes-${build}-${kind}`);
  fs.mkdirSync(path.join(folder, "views/parts"), { recursive: true });
  fs.cpSync(
    path.join(root, "node_modules"),
    path.join(folder, "node_modules"),
    { recursive: true },
  );
  fs.writeFileSync(
    path.join(folder, "views/package.json"),
    JSON.stringify({ type: kind }),
  );
  const lib = (file: string): string =>
    JSON.stringify(pathToFileURL(path.join(LIB, build, file)).href);
  const script = `
    const fs = require("node:fs");
    const cjs = ${kind === "commonjs"};
    const put = (file, own, part) => fs.writeFileSync("views/" + file + ".js", cjs
      ? (part ? "const part = require('" + part + "');" : "") + "module.exports = () => " + own
      : (part ? "import part from '" + part + ".js';" : "") + "export default () => " + own);
    Promise.all([
      import(${lib("render/adapters/react-adapter.js")}),
      import(${lib("render/features/hot-reload.js")}),
    ]).then(async (modules) => {
      const [{ ReactAdapter }, { HotReload }] =
        modules.map((module) => module.default ?? module);
      const quiet = { info() {}, warn() {}, error() {} };
      const adapter = new ReactAdapter();
      adapter.logger = quiet;
      await adapter.setup({ use() {}, set() {} }, { viewsDir: "views", ssr: { hydrate: false } });
      // The watcher itself is chokidar's.
      const reload = Object.assign(new HotReload("views"), { logger: quiet });
      const results = [];
      const show = () => adapter.render("home", {}).then(
        (html) => results.push(html), () => results.push("failed"));

      put("parts/child", "'child 1'");
      put("parts/middle", "part()", "./child");
      put("home", "'one, ' + part()", "./parts/middle");
      await show();
      put("home", "'second, ' + part()", "./parts/middle");
      await show();
      put("home", "(", "./parts/middle");
      await show();
      put("home", "'third, ' + part()", "./parts/middle");
      await show();
      put("parts/child", "'child 2'");
      reload.onFileChange("views/parts/child.js");
      await show();
      await show();
      console.log("results=" + JSON.stringify(results));
    });`;
  const { stdout, stderr } = spawnSync(process.execPath, ["-e", script], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "development" },
  });
  const results = /^results=(.*)$/m.exec(stdout)?.[1];
  if (!results) throw new Error(stdout + stderr);
  return JSON.parse(results);
}

describe.each(["cjs", "esm"] as const)("a changed view, %s build", (build) => {
  const shown = (child: number): Array<string> => [
    "one, child 1",
    "second, child 1",
    "failed",
    "third, child 1",
    `third, child ${child}`,
    `third, child ${child}`,
  ];

  it("shows in development, and so does what it has loaded", () => {
    expect(changes(build, "commonjs")).toEqual(shown(2));
  });

  it("shows as an ES module, whose imports Node keeps", () => {
    expect(changes(build, "module")).toEqual(shown(1));
  });
});
