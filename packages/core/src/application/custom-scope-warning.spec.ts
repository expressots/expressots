// What a start says about classes registered with a custom scope (EXP4013).

import "reflect-metadata";
import { setupAuthorization } from "../authorization/setup";
import { CreateModule } from "../container-module/container-module";
import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Container, injectable } from "../di/inversify";
import { Logger } from "../provider/logger/logger.provider";
import { ProviderManager } from "../provider/provider-manager";
import { CONTROLLER_KEY } from "./check-run";
import { warnOfCustomScopes } from "./custom-scope-warning";

// What another test file of this process has logged does not count here.
jest.mock("node:diagnostics_channel", () =>
  jest.requireActual("../../test/support/own-channels"),
);

@injectable()
class Settings {}
@injectable()
class Prices {}
@injectable()
class UnitOfWork {}

let container: Container;
let warn: jest.SpyInstance;

beforeEach(() => {
  resetDevWarnings();
  container = new Container();
  container.bind(Container).toConstantValue(container);
  container.bind(Logger).toSelf().inSingletonScope();
  warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
});

afterEach(() => {
  jest.restoreAllMocks();
  resetDevWarnings();
});

const summaries = (): Array<string> =>
  warn.mock.calls.map(([message]) => String(message).split("\n")[0]);

it("names one class, its scope and what to do", () => {
  container.bind("ISettings").to(Settings).inScope("tenant");

  warnOfCustomScopes(container);

  expect(warn.mock.calls).toEqual([
    [
      [
        'Settings (scope "tenant") has one instance, shared by all requests and all users.',
        "  Why: a custom scope has one instance for its name, not one for each value such as each tenant.",
        "  Fix: do not keep a user's or customer's data in it: pass the id in each call. Use @provideSingleton() if one instance for the whole application is meant: that is the same without this warning.",
        "  Code: EXP4013",
      ].join("\n"),
      "startup-warning",
    ],
  ]);
});

it("names every class and scope in one warning, however it was registered", () => {
  container.bind(Settings).toSelf().inScope("tenant");
  new ProviderManager(container).register(Prices, "tenant");
  container.bind("work").to(UnitOfWork).inScope("transaction");
  container
    .bind(Symbol("clock"))
    .toDynamicValue(() => new Date())
    .inScope("transaction");
  warn.mockClear();

  warnOfCustomScopes(container);
  warnOfCustomScopes(container);

  expect(summaries()).toEqual([
    'Prices and Settings (scope "tenant") and UnitOfWork and clock (scope "transaction") have one instance each, shared by all requests and all users.',
  ]);
});

it("says nothing about the built-in scopes", () => {
  container.bind(Settings).toSelf().inSingletonScope();
  container.bind(Prices).toSelf().inRequestScope();
  container.bind(UnitOfWork).toSelf().inTransientScope();
  container.bind("plain").to(UnitOfWork);
  container.bind("url").toConstantValue("http://localhost");

  warnOfCustomScopes(container);

  expect(warn).not.toHaveBeenCalled();
});

it("leaves out a controller: requests do not use the binding of its module", () => {
  @injectable()
  class SettingsController {}
  // What @controller() of adapter-express does.
  Reflect.defineMetadata(CONTROLLER_KEY, { path: "/" }, SettingsController);

  container.load(CreateModule([SettingsController], "tenant"));
  warnOfCustomScopes(container);
  expect(warn).not.toHaveBeenCalled();

  container.bind(Settings).toSelf().inScope("tenant");
  warnOfCustomScopes(container);
  expect(summaries()).toEqual([
    'Settings (scope "tenant") has one instance, shared by all requests and all users.',
  ]);
});

it("says nothing about what setupAuthorization() registers", () => {
  setupAuthorization(container);
  warn.mockClear();

  warnOfCustomScopes(container);

  expect(warn).not.toHaveBeenCalled();
  expect(container.get("IPermissionService")).toBe(
    container.get("IPermissionService"),
  );
});
