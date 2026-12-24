// A hook can throw anything. The log line says what it was, and every other
// provider is still shut down.

import "reflect-metadata";
import { Container, injectable } from "../../di/inversify";
import { METADATA_KEY } from "../../di/binding-decorator/constants";
import { Logger } from "../../provider/logger/logger.provider";
import { LifecycleRegistry } from "../lifecycle-registry";

const THROWN: Array<[string, unknown, string]> = [
  ["null", null, "null"],
  ["undefined", undefined, "undefined"],
  ["a text", "pool is busy", "pool is busy"],
  ["a number", 7, "7"],
  ["an object without a prototype", Object.create(null), "a thrown object"],
  ["an object with a message", { message: "pool is busy" }, "pool is busy"],
  ["an Error", new Error("pool is busy"), "pool is busy"],
  ["an Error without a message", new TypeError(), "TypeError"],
];

/** Both ways a hook fails: before it returns, and through its promise. */
const WAYS: Array<[string, (value: unknown) => () => unknown, string]> = [
  [
    "throws",
    (value) => () => {
      throw value;
    },
    "Failed to execute",
  ],
  ["rejects with", (value) => () => Promise.reject(value), ""],
];

const CASES = WAYS.flatMap(([way, make, says]) =>
  THROWN.map(
    ([name, value, text]) =>
      [way, name, make(value), says, value, text] as const,
  ),
);

describe("a lifecycle hook that throws something", () => {
  let provided: unknown;
  let error: jest.SpyInstance;

  beforeEach(() => {
    provided = Reflect.getMetadata(METADATA_KEY.provide, Reflect);
    error = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    Reflect.defineMetadata(METADATA_KEY.provide, provided ?? [], Reflect);
    jest.restoreAllMocks();
  });

  /** Providers in the order they are shut down: the first is `Failing`. */
  function setUp(hook: "bootstrap" | "shutdown", fail: () => unknown) {
    const ran: Array<string> = [];
    @injectable()
    class Failing {}
    Object.assign(Failing.prototype, { [hook]: fail });
    @injectable()
    class Slow {
      async shutdown(): Promise<void> {
        await new Promise((next) => setTimeout(next, 5));
        ran.push("slow");
      }
    }
    @injectable()
    class Last {
      shutdown(): void {
        ran.push("last");
      }
    }
    const container = new Container();
    const classes = [Failing, Slow, Last];
    for (const each of classes) container.bind(each).toSelf();
    Reflect.defineMetadata(
      METADATA_KEY.provide,
      classes.map((implementationType) => ({ implementationType })),
      Reflect,
    );
    const registry = new LifecycleRegistry(container);
    registry.discover();
    return { registry, ran };
  }

  it.each(CASES)(
    "shutdown() %s %s: all others are shut down",
    async (_way, _name, fail, says, _value, text) => {
      const { registry, ran } = setUp("shutdown", fail);

      await registry.executeShutdown("SIGTERM");

      expect(ran).toEqual(["last", "slow"]);
      expect(error.mock.calls).toEqual([
        [
          says
            ? `${says} shutdown for Failing: ${text}`
            : `Shutdown failed for Failing: ${text}`,
          "lifecycle-registry",
        ],
      ]);
    },
  );

  it.each(CASES)(
    "bootstrap() %s %s: the start fails with that value",
    async (_way, _name, fail, says, value, text) => {
      const { registry } = setUp("bootstrap", fail);

      const failed = await registry.executeBootstrap().then(
        () => "started",
        (reason: unknown) => ({ reason }),
      );

      expect(failed).toEqual({ reason: value });
      expect(error.mock.calls).toEqual([
        [
          says
            ? `${says} bootstrap for Failing: ${text}`
            : `Bootstrap failed for Failing: ${text}`,
          "lifecycle-registry",
        ],
      ]);
    },
  );
});
