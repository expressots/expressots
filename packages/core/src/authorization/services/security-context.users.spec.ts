// One SecurityContext asked for more than one user: it answers only with what
// belongs to the user of the last preload(), and says so once in development.

import "reflect-metadata";
import type { IPermissionService } from "./permission-service.interface";
import type { SecurityContext } from "./security-context";

/** A load the test ends itself. */
type Load = {
  userId: string;
  succeed: (permissions: Array<string>) => void;
  fail: () => void;
};

describe("SecurityContext asked for more than one user", () => {
  const environment = { ...process.env };
  let warned: Array<Array<unknown>>;
  let failed: jest.Mock;
  /** Every load that was started, in order. */
  let loads: Array<Load>;
  let create: () => SecurityContext;
  let context: SecurityContext;

  beforeEach(async () => {
    // Fresh modules: the warning is printed once per process.
    jest.resetModules();
    const { Logger } = await import("../../provider/logger/logger.provider");
    const { SecurityContext } = await import("./security-context");

    warned = [];
    jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation((...args: Array<unknown>) => {
        warned.push(args);
      });
    failed = jest.fn();
    jest.spyOn(Logger.prototype, "error").mockImplementation(failed);
    loads = [];
    const service = {
      getPermissions: (userId: string) =>
        new Promise<Array<string>>((resolve, reject) => {
          loads.push({
            userId,
            succeed: resolve,
            fail: () => reject(new Error("no database")),
          });
        }),
    } as IPermissionService;
    create = () => new SecurityContext(service, new Logger());
    context = create();
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  /** Preload a user whose load ends at once with these permissions. */
  async function load(userId: string, ...permissions: Array<string>) {
    const done = context.preload(userId);
    loads[loads.length - 1].succeed(permissions);
    await done;
  }

  describe("one user", () => {
    it("loads once", async () => {
      await load("ana", "read");
      await context.preload("ana");

      expect(loads).toHaveLength(1);
      expect(await context.getPermissions()).toEqual(["read"]);
      expect(warned).toEqual([]);
    });

    it("keeps what was added before the first preload() and after it", async () => {
      context.addPermission("before");
      await load("ana", "read");
      context.addPermission("after");
      await context.preload("ana");

      expect(await context.getPermissions()).toEqual([
        "before",
        "read",
        "after",
      ]);
    });

    it("loads again after a failed load, and keeps what was added", async () => {
      context.addPermission("added");
      const first = context.preload("ana");
      loads[0].fail();
      await first;
      expect(failed).toHaveBeenCalledTimes(1);
      expect(await context.getPermissions()).toEqual(["added"]);

      await load("ana", "read");

      expect(loads).toHaveLength(2);
      expect(await context.getPermissions()).toEqual(["added", "read"]);
      expect(warned).toEqual([]);
    });
  });

  describe("another user", () => {
    it("loads again and holds the new user's permissions only", async () => {
      await load("ana", "read", "delete");
      context.addPermission("added");
      await load("ben", "read");

      expect(loads.map(({ userId }) => userId)).toEqual(["ana", "ben"]);
      expect(await context.getPermissions()).toEqual(["read"]);
      expect(await context.hasPermission("delete")).toBe(false);
      expect(await context.hasPermission("added")).toBe(false);
    });

    it("drops everything before the load is awaited", async () => {
      await load("ana", "read");
      context.addPermission("added");
      const second = context.preload("ben");

      expect(await context.getPermissions()).toEqual([]);

      loads[1].succeed([]);
      await second;
    });

    it("holds nothing when the load fails, and can load again", async () => {
      await load("ana", "read");
      context.addPermission("added");
      const second = context.preload("ben");
      loads[1].fail();
      await second;

      expect(await context.getPermissions()).toEqual([]);
      expect(await context.hasPermission("read")).toBe(false);

      await load("ben", "write");
      expect(await context.getPermissions()).toEqual(["write"]);
    });

    it("loads again for a user it held before", async () => {
      await load("ana", "read");
      await load("ben", "write");
      await load("ana", "list");

      expect(loads).toHaveLength(3);
      expect(await context.getPermissions()).toEqual(["list"]);
    });
  });

  describe("overlapping loads", () => {
    it("a load that ends after another user's adds nothing", async () => {
      const ana = context.preload("ana");
      const ben = context.preload("ben");
      loads[1].succeed(["write"]);
      await ben;
      loads[0].succeed(["read"]);
      await ana;

      expect(await context.getPermissions()).toEqual(["write"]);
    });

    it("a load that ends before the other user's adds nothing either", async () => {
      const ana = context.preload("ana");
      const ben = context.preload("ben");
      loads[0].succeed(["read"]);
      await ana;
      expect(await context.getPermissions()).toEqual([]);

      loads[1].succeed(["write"]);
      await ben;
      await context.preload("ben");

      expect(loads).toHaveLength(2);
      expect(await context.getPermissions()).toEqual(["write"]);
    });

    it("a user's old load adds nothing after another user's turn", async () => {
      const old = context.preload("ana");
      const ben = context.preload("ben");
      const now = context.preload("ana");
      loads[0].succeed(["revoked"]);
      loads[1].succeed(["write"]);
      loads[2].succeed(["read"]);
      await Promise.all([old, ben, now]);

      expect(await context.getPermissions()).toEqual(["read"]);
    });

    it("an old load that fails leaves the new user's permissions", async () => {
      const ana = context.preload("ana");
      const ben = context.preload("ben");
      loads[1].succeed(["write"]);
      await ben;
      loads[0].fail();
      await ana;
      await context.preload("ben");

      expect(loads).toHaveLength(2);
      expect(await context.getPermissions()).toEqual(["write"]);
    });
  });

  describe("the development warning", () => {
    it("is printed once per process, with why and fix, and names no user", async () => {
      await load("ana");
      await load("ben");
      await load("ana");
      context = create();
      await load("ana");
      await load("ben");

      expect(warned).toEqual([[expect.any(String), "dev-warning"]]);
      const text = String(warned[0][0]);
      expect(text).toMatch(/second user\.[^]*\n {2}Why: [^]*\n {2}Fix: /);
      expect(text).toContain("requests overlap");
      expect(text).toContain("IPermissionService");
      expect(text).toContain("getUser()");
      expect(text).not.toMatch(/\bana\b|\bben\b/);
    });

    it.each([
      ["in production", { NODE_ENV: "production" }],
      ["when warnings are off", { EXPRESSOTS_DEV_WARNINGS: "off" }],
    ])("is silent %s, where it loads again all the same", async (_, env) => {
      Object.assign(process.env, env);

      await load("ana", "read");
      await load("ben", "write");

      expect(warned).toEqual([]);
      expect(await context.getPermissions()).toEqual(["write"]);
    });
  });
});
