// Which PermissionGuard gets a SecurityContext: none that is made with `new`,
// only a subclass bound in the container.

import "reflect-metadata";
import { Container, injectable } from "../../di/inversify";
import { Logger } from "../../provider/logger/logger.provider";
import { Guard } from "../guard-decorators";
import { GuardRegistry } from "../guard-registry";
import type { GuardClass, GuardContext, IGuard } from "../guard.interface";
import { SecurityContext } from "../services/security-context";
import { setupAuthorization } from "../setup";
import { PermissionGuard, RequirePermission } from "./permission.guard";

@Guard({ priority: 20 })
@injectable()
class UnboundGuard extends PermissionGuard {
  constructor() {
    super("documents:read");
  }
}

@Guard({ priority: 20 })
@injectable()
class BoundGuard extends PermissionGuard {
  constructor() {
    super("documents:read");
  }
}

/** A principal that has every permission. */
const context = {
  principal: { details: { id: "u1" }, hasPermission: async () => true },
  request: {},
  route: { method: "GET", path: "/documents" },
} as unknown as GuardContext;

describe("PermissionGuard and SecurityContext", () => {
  let registry: GuardRegistry;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const container = new Container();
    container.bind(Container).toConstantValue(container);
    container.bind(Logger).toSelf().inSingletonScope();
    container.bind(BoundGuard).toSelf();
    setupAuthorization(container);
    registry = container.get(GuardRegistry);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const held = (guard: IGuard) =>
    (guard as unknown as { securityContext?: unknown }).securityContext;

  it.each<[string, GuardClass | IGuard]>([
    ["RequirePermission()", RequirePermission("documents:read")],
    ["a subclass that is not bound", UnboundGuard],
  ])("%s gets none and asks the principal", async (_, given) => {
    const guard = registry.get(given);

    expect(held(guard)).toBeUndefined();
    expect(await guard.canActivate(context)).toMatchObject({ allowed: true });
  });

  it("a subclass bound in the container gets one, which nothing fills", async () => {
    const guard = registry.get(BoundGuard);

    expect(held(guard)).toBeInstanceOf(SecurityContext);
    expect(await guard.canActivate(context)).toMatchObject({ allowed: false });
  });
});
