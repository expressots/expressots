/* eslint-disable @typescript-eslint/no-explicit-any */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vm from "node:vm";
import { isInsideFolder } from "../adapters/base-adapter";
import { EjsAdapter } from "../adapters/ejs-adapter";
import { HandlebarsAdapter } from "../adapters/handlebars-adapter";
import { PugAdapter } from "../adapters/pug-adapter";
import { ReactAdapter } from "../adapters/react-adapter";

describe("isInsideFolder", () => {
  it.each([
    ["/app/views", "/app/views/home.ejs", true],
    ["/app/views", "/app/views/users/profile.ejs", true],
    ["/app/views", "/app/views/..home.ejs", true],
    ["/", "/home.ejs", true],
    ["/app/views", "/app/views", false],
    ["/app/views", "/app", false],
    ["/app/views", "/app/config.ejs", false],
    ["/app/views", "/app/views-old/home.ejs", false],
  ])("in %s, %s: %s", (folder, file, inside) => {
    expect(isInsideFolder(folder, file, path.posix)).toBe(inside);
  });

  it.each([
    ["C:\\app\\views", "C:\\app\\views\\users\\profile.ejs", true],
    ["C:\\app\\views", "c:\\APP\\views\\home.ejs", true],
    ["C:\\app\\views", "C:\\app\\config.ejs", false],
    ["C:\\app\\views", "C:\\app\\views-old\\home.ejs", false],
    ["C:\\app\\views", "D:\\app\\views\\home.ejs", false],
    ["C:\\app\\views", "\\\\server\\share\\home.ejs", false],
  ])("on Windows, in %s, %s: %s", (folder, file, inside) => {
    expect(isInsideFolder(folder, file, path.win32)).toBe(inside);
  });
});

describe.each([
  ["ejs", () => new EjsAdapter(), ".ejs", "resolveView"],
  ["pug", () => new PugAdapter(), ".pug", "resolveView"],
  ["hbs", () => new HandlebarsAdapter(), ".hbs", "resolveView"],
  ["react", () => new ReactAdapter(), ".tsx", "resolveComponentPath"],
])("the file of a view, %s", (_engine, create, extension, method) => {
  let root: string;
  let views: string;
  let shared: string;

  const write = (...parts: Array<string>): string => {
    const file = path.join(...parts) + extension;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
    return file;
  };
  const find = (view: string, viewsDir: string | Array<string>): string => {
    const adapter = create() as any;
    adapter.setViewsDir(viewsDir);
    return adapter[method](view);
  };

  beforeEach(() => {
    root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "expressots-views-")),
    );
    views = path.join(root, "views");
    shared = path.join(root, "shared");
    write(views, "home");
    write(views, "users", "profile");
    write(shared, "footer");
    write(root, "note");
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("is found with and without its extension, and in a folder", () => {
    const home = path.join(views, `home${extension}`);
    expect(find("home", views)).toBe(home);
    expect(find(`home${extension}`, views)).toBe(home);
    expect(find("/home", views)).toBe(home);
    expect(find("users/../home", views)).toBe(home);
    expect(find("users/profile", views)).toBe(
      path.join(views, "users", `profile${extension}`),
    );
  });

  it("is found in each folder of a list, the first one first", () => {
    write(shared, "home");
    const footer = path.join(shared, `footer${extension}`);
    expect(find("footer", [views, shared])).toBe(footer);
    expect(find("../shared/footer", [views, shared])).toBe(footer);
    expect(find("home", [views, shared])).toBe(
      path.join(views, `home${extension}`),
    );
  });

  it("has its place in the first folder when there is none", () => {
    expect(find("missing", [views, shared])).toBe(
      path.join(views, `missing${extension}`),
    );
  });

  it("is not looked for on the disk again once it is compiled and cached", () => {
    const adapter = create() as any;
    adapter.setViewsDir(views);
    const home = adapter[method]("home");
    adapter.cacheView(home, () => "");
    fs.unlinkSync(home);
    expect(adapter[method]("home")).toBe(home);
  });

  it.each(["../note", "users/../../note", "../shared/footer", "../missing"])(
    "is refused outside viewsDir: %s",
    (view) => {
      expect(() => find(view, views)).toThrow(
        `View '${view}' is outside viewsDir. Name a view inside it, or add the folder`,
      );
    },
  );

  // Windows lets only some accounts make symbolic links to files.
  (process.platform === "win32" ? it.skip : it)(
    "follows symbolic links that stay in the folders, and no other",
    () => {
      fs.symlinkSync(
        path.join(views, `home${extension}`),
        path.join(views, `start${extension}`),
      );
      fs.symlinkSync(shared, path.join(views, "linked"));

      expect(find("start", views)).toBe(path.join(views, `start${extension}`));
      expect(() => find("linked/footer", views)).toThrow("outside viewsDir");
      expect(find("linked/footer", [views, shared])).toBe(
        path.join(views, "linked", `footer${extension}`),
      );
    },
  );

  it("is found when viewsDir itself is a symbolic link", () => {
    const link = path.join(root, "current");
    fs.symlinkSync(views, link, "junction");
    expect(find("home", link)).toBe(path.join(link, `home${extension}`));
  });
});

describe("the page of the React adapter", () => {
  it("holds the view name and the data as values its script can read", () => {
    const view = 'a"</script><b>&';
    const data = { title: "</script><!--&" };
    const page: string = (new ReactAdapter() as any).wrapWithHydration(
      "<p>hi</p>",
      view,
      data,
    );
    const script = page.slice(
      page.indexOf("<script>") + "<script>".length,
      page.indexOf("</script>"),
    );

    expect(script).not.toContain("<");
    const window: Record<string, unknown> = {};
    vm.runInNewContext(script, { window });
    expect(window).toEqual({ __INITIAL_DATA__: data, __COMPONENT__: view });
  });
});
