// A start refuses classes registered with a custom scope (EXP4013).

import "reflect-metadata";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { setupAuthorization } from "../authorization/setup";
import { CreateModule } from "../container-module/container-module";
import {
  Container,
  inject,
  injectable,
  type interfaces,
  unmanaged,
} from "../di/inversify";
import { Logger } from "../provider/logger/logger.provider";
import { ProviderManager } from "../provider/provider-manager";
import { CONTROLLER_KEY } from "../di/scope/custom-scope";
import { refuseCustomScopes } from "./custom-scopes";

@injectable()
class Settings {}
@injectable()
class Prices {}
@injectable()
class UnitOfWork {}

let container: Container;

beforeEach(() => {
  container = new Container();
  container.bind(Container).toConstantValue(container);
  container.bind(Logger).toSelf().inSingletonScope();
  jest.spyOn(Logger.prototype, "warn").mockImplementation();
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** The error a start with these bindings ends with, or `undefined`. */
function refusal(requestedBy?: string): FrameworkError | undefined {
  try {
    refuseCustomScopes(container, requestedBy);
  } catch (error) {
    return error as FrameworkError;
  }
}
const summary = (): string | undefined => refusal()?.message.split("\n")[0];

it("names one class, its scope and what to do", () => {
  container.bind("ISettings").to(Settings).inScope("tenant");

  const error = refusal("App");

  expect(error).toBeInstanceOf(FrameworkError);
  expect(error?.code).toBe("EXP4013");
  expect(error?.message).toBe(
    [
      'Settings (scope "tenant") has one instance, shared by all requests and all users.',
      "  Requested by: App",
      "  Why: a custom scope has one instance for its name, not one for each value such as each tenant.",
      "  Fix: register it with @provideSingleton(), or bind(X).to(X).inSingletonScope(), and pass the tenant's or user's id in each call. Keep no user's or customer's data in a field.",
      "  Code: EXP4013",
    ].join("\n"),
  );
});

it("names every class and scope in one error, however it was registered", () => {
  container.bind(Settings).toSelf().inScope("tenant");
  new ProviderManager(container).register(Prices, "tenant");
  container.bind("work").to(UnitOfWork).inScope("transaction");
  container
    .bind(Symbol("clock"))
    .toDynamicValue(() => new Date())
    .inScope("transaction");

  expect(summary()).toBe(
    'Prices and Settings (scope "tenant") and UnitOfWork and clock (scope "transaction") have one instance each, shared by all requests and all users.',
  );
});

it("accepts the built-in scopes", () => {
  container.bind(Settings).toSelf().inSingletonScope();
  container.bind(Prices).toSelf().inRequestScope();
  container.bind(UnitOfWork).toSelf().inTransientScope();
  container.bind("plain").to(UnitOfWork);
  container.bind("url").toConstantValue("http://localhost");

  expect(refusal()).toBeUndefined();
});

it("leaves out a controller: requests do not use the binding of its module", () => {
  @injectable()
  class SettingsController {}
  // What @controller() of adapter-express does.
  Reflect.defineMetadata(CONTROLLER_KEY, { path: "/" }, SettingsController);

  container.load(CreateModule([SettingsController], "tenant"));
  expect(refusal()).toBeUndefined();

  // Another application: this one has started, and refuses the next line.
  container = new Container();
  container.load(CreateModule([SettingsController], "tenant"));
  container.bind(Settings).toSelf().inScope("tenant");
  expect(summary()).toBe(
    'Settings (scope "tenant") has one instance, shared by all requests and all users.',
  );
});

it("accepts what setupAuthorization() registers", () => {
  setupAuthorization(container);

  expect(refusal()).toBeUndefined();
  expect(container.get("IPermissionService")).toBe(
    container.get("IPermissionService"),
  );
});

it("refuses a class whose own @unmanaged() shifts its arguments", () => {
  const built = jest.fn();
  @injectable()
  class Report {
    constructor(
      @unmanaged() public readonly limit: number,
      @inject(Settings) public readonly settings: Settings,
    ) {
      built();
    }
  }
  container.bind(Settings).toSelf();
  container.bind(Report).toSelf();

  const error = refusal("App");

  expect(error?.code).toBe("EXP1002");
  expect(error?.message).toContain("argument 0 would receive Settings");
  expect(built).not.toHaveBeenCalled();
});

it("accepts such a class when the application builds it itself", () => {
  @injectable()
  class Report {
    constructor(
      @unmanaged() public readonly limit: number,
      @inject(Settings) public readonly settings: Settings,
    ) {}
  }
  container
    .bind("Newable<Report>")
    .toConstructor(Report as interfaces.Newable<Report>);

  expect(refusal()).toBeUndefined();
  const Made = container.get<typeof Report>("Newable<Report>");
  expect(new Made(3, new Settings())).toMatchObject({
    limit: 3,
    settings: expect.any(Settings),
  });
});

it("leaves the other errors of a constructor to the moment it is built", () => {
  @injectable()
  class Report {
    constructor(@inject("nobody provides it") public readonly it: unknown) {}
  }
  container.bind(Report).toSelf();

  expect(refusal()).toBeUndefined();
});
