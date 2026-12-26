// The development warning that names the options setupAuthorization() no longer
// has: an application in JavaScript can still set them. That guards decide the same with them, over HTTP, is in the
// Express adapter's `authorization-no-effect.spec.ts`.

import "reflect-metadata";

describe("setupAuthorization() with options that 5.0 removed", () => {
  const environment = { ...process.env };
  let logged: Array<Array<unknown>>;
  let start: (config?: object, securityContext?: unknown) => void;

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
    start = (config, securityContext) => {
      const container = new Container();
      container.bind(Container).toConstantValue(container);
      container.bind(Logger).toSelf().inSingletonScope();
      if (securityContext)
        container.bind("ISecurityContext").toConstantValue(securityContext);
      setupAuthorization(container, config);
    };
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  it("names every one that is set in one warning, once, with what to do instead", () => {
    const config = {
      enablePreloading: true,
      enableCaching: true,
      scopeExtractors: {},
      defaultGuardPriority: 100,
    };
    start(config);
    start(config);

    expect(logged).toEqual([[expect.any(String), "dev-warning"]]);
    expect(logged[0][0]).toMatch(
      /no longer has, and does not read: enablePreloading, enableCaching, scopeExtractors, defaultGuardPriority\.\n {2}Why: [^]*\n {2}Fix: remove it\./,
    );
    for (const instead of [
      "hasPermission()",
      "enableCaching: set cacheable: true in the @Guard() of a guard you pass as a class, and as a property of one you pass as an instance.",
      "IScopeExtractor",
      "defaultGuardPriority: set priority in the @Guard() of a guard you pass as a class, and as a property of one you pass as an instance.",
    ])
      expect(logged[0][0]).toContain(instead);
  });

  it.each([
    [{ enablePreloading: false }, "enablePreloading"],
    [{ enableCaching: false }, "enableCaching"],
    [{ scopeExtractors: { tenant: () => "t" } }, "scopeExtractors"],
    [{ defaultGuardPriority: 0 }, "defaultGuardPriority"],
  ])("names only what the application sets: %j", (config, name) => {
    start(config);

    expect(logged).toHaveLength(1);
    expect(logged[0][0]).toContain(`does not read: ${name}.`);
  });

  it("names an ISecurityContext that the application binds itself", () => {
    start({}, { hasPermission: () => true });

    expect(logged).toHaveLength(1);
    expect(logged[0][0]).toContain(
      "does not read: the ISecurityContext in the container.",
    );
  });

  it("says nothing about the defaults", () => {
    start();
    start({});
    start({ enableCaching: undefined });

    expect(logged).toEqual([]);
  });

  it.each([
    ["in production", { NODE_ENV: "production" }],
    ["when warnings are off", { EXPRESSOTS_DEV_WARNINGS: "off" }],
  ])("is silent %s", (_, env) => {
    Object.assign(process.env, env);

    start({ enableCaching: true });

    expect(logged).toEqual([]);
  });
});
