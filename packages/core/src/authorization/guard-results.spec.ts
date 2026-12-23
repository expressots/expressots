// What a cacheable guard answered belongs to one request, whatever its id is.

import "reflect-metadata";
import { Container } from "../di/inversify";
import { Logger } from "../provider/logger/logger.provider";
import { GuardExecutor } from "./guard-executor";
import { GuardRegistry } from "./guard-registry";
import type { GuardContext, IGuard } from "./guard.interface";
import { GuardCache } from "./services/guard-cache";
import type { IGuardCache } from "./services/guard-cache.interface";

const setUp = (cache: IGuardCache) => {
  const canActivate = jest.fn(
    async ({ principal }: GuardContext) =>
      (principal as unknown as { signedIn: boolean }).signedIn,
  );
  const guard = { cacheable: true, canActivate } as unknown as IGuard;
  const logger = new Logger();
  const executor = new GuardExecutor(
    new GuardRegistry(new Container(), logger),
    cache,
    logger,
  );
  const ask = async (request: object, signedIn: boolean): Promise<boolean> =>
    (
      await executor.execute([guard], {
        request,
        principal: { signedIn },
        scope: { request: "the-same-id" },
        route: { controller: "C", method: "GET", path: "/secret" },
      } as unknown as GuardContext)
    ).allowed;
  return { ask, canActivate };
};

const custom = (): IGuardCache => {
  const own = new GuardCache();
  return {
    get: (scope, key) => own.get(scope, key),
    set: (scope, key, result) => own.set(scope, key, result),
    clearScope: (scope) => own.clearScope(scope),
    clear: () => own.clear(),
  };
};

describe.each([
  ["the framework's cache", () => new GuardCache()],
  ["a cache of the application's own", custom],
])("guard results with %s", (_, make) => {
  it("does not let in a caller who repeats the id of another request", async () => {
    const { ask } = setUp(make());
    expect(await ask({}, true)).toBe(true);
    expect(await ask({}, false)).toBe(false);
  });

  it("asks a guard once for one request", async () => {
    const { ask, canActivate } = setUp(make());
    const request = {};
    await ask(request, true);
    await ask(request, true);
    expect(canActivate).toHaveBeenCalledTimes(1);
  });
});

it("keeps nothing in the framework's cache once a request is answered", async () => {
  const cache = new GuardCache();
  const { ask } = setUp(cache);
  for (let n = 0; n < 50; n++) await ask({}, true);
  expect((cache as unknown as { cache: Map<string, unknown> }).cache.size).toBe(
    0,
  );
});
