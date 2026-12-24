// The development warning that names the options of setupAuthorization() that
// have no effect. That guards decide the same with them, over HTTP, is in the
// Express adapter's `authorization-no-effect.spec.ts`.

import "reflect-metadata";
import type { AuthorizationConfig } from "./authorization-config.interface";

describe("setupAuthorization() with options that have no effect", () => {
  const environment = { ...process.env };
  let logged: Array<Array<unknown>>;
  let start: (config?: AuthorizationConfig) => void;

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
    };
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  it("names every one that is set in one warning, once, with what to do instead", () => {
    const config: AuthorizationConfig = {
      enablePreloading: true,
      enableCaching: true,
      scopeExtractors: {},
      defaultGuardPriority: 100,
    };
    start(config);
    start(config);

    expect(logged).toEqual([[expect.any(String), "dev-warning"]]);
    expect(logged[0][0]).toMatch(
      /have no effect: enablePreloading, enableCaching, scopeExtractors, defaultGuardPriority\.\n {2}Why: [^]*\n {2}Fix: remove them/,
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
    expect(logged[0][0]).toContain(`have no effect: ${name}.`);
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
