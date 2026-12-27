// A class that extends GuardCache and overrides what GuardExecutor does not
// call: the start is refused, whichever way the class is bound.

import "reflect-metadata";
import { Container, injectable } from "../../di/inversify";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { Logger } from "../../provider/logger/logger.provider";
import { GuardExecutor } from "../guard-executor";
import { GuardResult } from "../guard.interface";
import { setupAuthorization } from "../setup";
import { GuardCache } from "./guard-cache";
import type { IGuardCache } from "./guard-cache.interface";

@injectable()
class AuditedCache extends GuardCache {
  override get(scope: string, key: string): GuardResult | null {
    return super.get(scope, key);
  }
}

@injectable()
class NamedCache extends GuardCache {
  readonly region = "eu";
}

@injectable()
class FieldCache extends GuardCache {
  override set = (): void => undefined;
}

@injectable()
class OwnCache implements IGuardCache {
  get(): null {
    return null;
  }
  set(): void {}
  clearScope(): void {}
  clear(): void {}
}

/** Set up authorization with what `bind` binds, and make the executor. */
function start(bind: (container: Container) => void): GuardExecutor {
  const container = new Container();
  container.bind(Container).toConstantValue(container);
  container.bind(Logger).toSelf().inSingletonScope();
  bind(container);
  setupAuthorization(container);
  return container.get(GuardExecutor);
}

const token = "IGuardCache";

it.each<[string, string, (container: Container) => void]>([
  [
    "a class",
    "AuditedCache extends GuardCache and overrides get()",
    (c) => void c.bind(token).to(AuditedCache).inSingletonScope(),
  ],
  [
    "an instance",
    "AuditedCache extends GuardCache and overrides get()",
    (c) => void c.bind(token).toConstantValue(new AuditedCache()),
  ],
  [
    "a factory's result",
    "AuditedCache extends GuardCache and overrides get()",
    (c) => void c.bind(token).toDynamicValue(() => new AuditedCache()),
  ],
  [
    "a class with the method in a field",
    "FieldCache extends GuardCache and overrides set()",
    (c) => void c.bind(token).to(FieldCache).inSingletonScope(),
  ],
])("refuses %s that overrides a method", (_, summary, bind) => {
  let error: unknown;
  try {
    start(bind);
  } catch (thrown) {
    error = thrown;
  }

  expect(error).toBeInstanceOf(FrameworkError);
  const { code, message } = error as FrameworkError;
  expect(code).toBe("EXP4019");
  expect(message).toContain(summary);
  expect(message).toContain("Fix: ");
  expect(message).toContain("IGuardCache");
});

it.each<[string, (container: Container) => void]>([
  ["no cache of its own", () => undefined],
  [
    "a class that implements IGuardCache",
    (c) => void c.bind(token).to(OwnCache),
  ],
  [
    "a subclass that overrides none of the three",
    (c) => void c.bind(token).to(NamedCache).inSingletonScope(),
  ],
])("starts with %s", (_, bind) => {
  expect(start(bind)).toBeInstanceOf(GuardExecutor);
});
