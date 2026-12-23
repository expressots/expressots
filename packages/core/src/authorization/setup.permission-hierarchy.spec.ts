// The development warning that `permissionHierarchy` changes no guard's
// answer. What guards do over HTTP is in the Express adapter's
// `permission-hierarchy.spec.ts`.

import "reflect-metadata";

describe("setupAuthorization() with permissionHierarchy", () => {
  const environment = { ...process.env };
  let logged: Array<Array<unknown>>;
  let start: (config?: object) => {
    inheritsFrom(a: string, b: string): boolean;
  };

  beforeEach(async () => {
    // Fresh modules: the warning is printed once per process.
    jest.resetModules();
    const { Container } = await import("../di/inversify");
    const { Logger } = await import("../provider/logger/logger.provider");
    const { setupAuthorization } = await import("./setup");

    logged = [];
    jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation((...args: Array<unknown>) => {
        logged.push(args);
      });
    start = (config) => {
      const container = new Container();
      container.bind(Container).toConstantValue(container);
      container.bind(Logger).toSelf().inSingletonScope();
      setupAuthorization(container, config);
      return container.get("IPermissionHierarchy");
    };
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  const permissionHierarchy = { owner: ["admin"] };

  it("says once that no guard reads it, and what to do instead", () => {
    start({ permissionHierarchy });
    start({ permissionHierarchy });

    expect(logged).toEqual([
      [
        expect.stringContaining("permissionHierarchy is deprecated"),
        "dev-warning",
      ],
    ]);
    expect(logged[0][0]).toMatch(
      /Why: no guard reads it[^]*Fix: .*isInRole\(\)/,
    );
  });

  it("says nothing when it is not set", () => {
    start();
    start({ enableCaching: true });

    expect(logged).toEqual([]);
  });

  it.each([
    ["in production", { NODE_ENV: "production" }],
    ["when warnings are off", { EXPRESSOTS_DEV_WARNINGS: "off" }],
  ])("is silent %s", (_, env) => {
    Object.assign(process.env, env);

    start({ permissionHierarchy });

    expect(logged).toEqual([]);
  });

  it("still configures the service, for code that asks it", () => {
    expect(start({ permissionHierarchy }).inheritsFrom("owner", "user")).toBe(
      true,
    );
    expect(start().inheritsFrom("owner", "user")).toBe(false);
  });
});
