// A cache of the application's own is told once when a request ends. Over real
// HTTP: `guard-cache-scope.spec.ts` of the Express adapter.

import "reflect-metadata";
import { EventEmitter } from "node:events";
import { Container } from "../../di/inversify";
import { Logger } from "../../provider/logger/logger.provider";
import { GuardExecutor } from "../guard-executor";
import { GuardRegistry } from "../guard-registry";
import type { GuardContext, IGuard, GuardResult } from "../guard.interface";
import { GuardCache } from "../services/guard-cache";
import type { IGuardCache } from "../services/guard-cache.interface";

class PlainMapCache implements IGuardCache {
  readonly entries = new Map<string, GuardResult>();
  readonly scopes = new Set<string>();
  readonly cleared: Array<string> = [];

  get(scope: string, key: string): GuardResult | null {
    this.scopes.add(scope);
    return this.entries.get(`${scope} ${key}`) ?? null;
  }
  set(scope: string, key: string, result: GuardResult): void {
    this.scopes.add(scope);
    this.entries.set(`${scope} ${key}`, result);
  }
  clearScope(scope: string): void {
    this.cleared.push(scope);
    for (const key of this.entries.keys())
      if (key.startsWith(`${scope} `)) this.entries.delete(key);
  }
  clear(): void {
    this.entries.clear();
  }
}

/** What the executor reads of a response, or of a connection. */
class Closable extends EventEmitter {
  closed = false;
  destroyed = false;
  constructor(readonly socket?: Closable | null) {
    super();
  }
  close(): void {
    this.closed = this.destroyed = true;
    this.emit("close");
  }
}

const guard = (
  answer: () => boolean | Promise<boolean> = () => true,
  cacheable = true,
): IGuard => ({ cacheable, canActivate: async () => answer() });

function setUp<T extends IGuardCache>(cache: T) {
  const logger = new Logger();
  const error = jest.spyOn(logger, "error").mockImplementation(() => {});
  const executor = new GuardExecutor(
    new GuardRegistry(new Container(), logger),
    cache,
    logger,
  );
  const ask = async (
    response: unknown,
    guards: Array<IGuard> = [guard()],
    request: object = {},
  ): Promise<boolean> =>
    (
      await executor.execute(guards, {
        request,
        response,
        route: { controller: "C", method: "GET", path: "/" },
      } as unknown as GuardContext)
    ).allowed;
  return { ask, cache, error };
}

describe("a guard cache of the application's own", () => {
  it("is told once when the response closes, whatever the number of guards", async () => {
    const { ask, cache } = setUp(new PlainMapCache());
    const response = new Closable();
    const request = {};
    await ask(response, [guard(), guard()], request);
    await ask(response, [guard()], request);

    expect(cache.entries.size).toBe(3);
    expect(cache.cleared).toEqual([]);
    expect(response.listenerCount("close")).toBe(1);

    response.close();
    response.emit("close");

    expect(cache.entries.size).toBe(0);
    expect(cache.scopes.size).toBe(1);
    expect(cache.cleared).toEqual([...cache.scopes]);
  });

  it("is told of a refused request, and of its own scope only", async () => {
    const { ask, cache } = setUp(new PlainMapCache());
    const refused = new Closable();
    await ask(new Closable());
    expect(await ask(refused, [guard(), guard(() => false)])).toBe(false);

    refused.close();

    expect(cache.cleared).toEqual([[...cache.scopes][1]]);
    expect(cache.entries.size).toBe(1);
  });

  it("keeps nothing of a guard that ends after the response closed", async () => {
    const { ask, cache } = setUp(new PlainMapCache());
    const response = new Closable();
    let end = (_allowed: boolean): void => {};
    const slow = guard(() => new Promise<boolean>((done) => (end = done)));
    const after = guard();
    const asked = ask(response, [slow, after]);
    await new Promise(setImmediate);

    response.close();
    end(true);

    expect(await asked).toBe(true);
    expect(cache.entries.size).toBe(0);
    expect(cache.cleared).toEqual([...cache.scopes]);
  });

  it("is given no scope for a response that is closed already", async () => {
    const { ask, cache } = setUp(new PlainMapCache());
    const response = new Closable();
    response.close();

    expect(await ask(response)).toBe(true);
    expect(await ask(response, [guard(() => false)])).toBe(false);
    expect(cache.scopes.size).toBe(0);
    expect(response.listenerCount("close")).toBe(0);
  });

  describe("for answers that wait for an earlier one on the connection", () => {
    it("is told when the connection closes, with one listener on it", async () => {
      const { ask, cache } = setUp(new PlainMapCache());
      const socket = new Closable();
      const answers = Array.from({ length: 12 }, () => new Closable(null));
      for (const answer of answers) await ask(answer, [guard()], { socket });
      expect(socket.listenerCount("close")).toBe(1);

      answers[0].close();
      expect(cache.cleared).toHaveLength(1);
      socket.close();
      answers[1].close();

      expect(cache.entries.size).toBe(0);
      expect(cache.cleared).toEqual([...cache.scopes]);
      expect(cache.cleared).toHaveLength(12);
    });

    it("is given no scope when the connection is closed already", async () => {
      const { ask, cache } = setUp(new PlainMapCache());
      const socket = new Closable();
      socket.close();

      expect(await ask(new Closable(null), [guard()], { socket })).toBe(true);
      expect(cache.scopes.size).toBe(0);
    });
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("no store");
      },
    ],
    [
      "rejects",
      async () => {
        throw new Error("no store");
      },
    ],
  ])("is named in the log, once, when its clearScope() %s", async (_, fail) => {
    class BrokenCache extends PlainMapCache {
      override clearScope(): void {
        return fail() as unknown as void;
      }
    }
    const { ask, error } = setUp(new BrokenCache());
    const response = new Closable();
    await ask(response, [guard(), guard()]);

    expect(() => response.close()).not.toThrow();
    await new Promise(setImmediate);

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toMatch(
      /^BrokenCache\.clearScope\(\) failed, .*no store$/,
    );
  });

  it.each([
    ["no response", undefined],
    ["an empty response", {}],
    ["a queued response without a connection", { socket: null }],
  ])("works with %s", async (_, response) => {
    const { ask, cache, error } = setUp(new PlainMapCache());
    const request = {};
    const canActivate = jest.fn(async () => true);
    const once = { cacheable: true, canActivate };

    expect(await ask(response, [once], request)).toBe(true);
    expect(await ask(response, [once], request)).toBe(true);
    expect(canActivate).toHaveBeenCalledTimes(1);
    expect(cache.scopes.size).toBe(1);
    expect(error).not.toHaveBeenCalled();
  });
});

// As the comments of IGuardCache and GuardCache say.
describe("a class that extends GuardCache", () => {
  class ExtendedCache extends GuardCache {
    readonly calls: Array<string> = [];
    override get(scope: string, key: string): GuardResult | null {
      this.calls.push("get");
      return super.get(scope, key);
    }
    override set(scope: string, key: string, result: GuardResult): void {
      this.calls.push("set");
      super.set(scope, key, result);
    }
    override clearScope(scope: string): void {
      this.calls.push("clearScope");
      super.clearScope(scope);
    }
  }

  it("is taken for the framework's own, and none of its methods is called", async () => {
    const { ask, cache } = setUp(new ExtendedCache());
    const response = new Closable();
    const canActivate = jest.fn(async () => true);
    const once = { cacheable: true, canActivate };

    await ask(response, [once, once]);
    response.close();

    expect(canActivate).toHaveBeenCalledTimes(1);
    expect(cache.calls).toEqual([]);
  });
});

it("a GuardCache from another copy of the package is told when a request ends", async () => {
  let Other = GuardCache;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Other = require("../services/guard-cache").GuardCache;
  });
  const { ask, cache } = setUp(new Other());
  const kept = (cache as unknown as { cache: Map<string, unknown> }).cache;
  const response = new Closable();

  await ask(response);
  expect(cache).not.toBeInstanceOf(GuardCache);
  expect(kept.size).toBe(1);

  response.close();
  expect(kept.size).toBe(0);
});

describe("no listener is added", () => {
  it.each([
    ["with the framework's cache", new GuardCache(), true],
    ["without a cacheable guard", new PlainMapCache(), false],
  ])("%s", async (_, cache, cacheable) => {
    const { ask } = setUp<IGuardCache>(cache);
    const response = new Closable(null);
    const socket = new Closable();

    expect(
      await ask(response, [guard(() => true, cacheable)], { socket }),
    ).toBe(true);
    expect(response.eventNames()).toEqual([]);
    expect(socket.eventNames()).toEqual([]);
  });
});
