// A start that waits for a provider's bootstrap() says which one, after 10
// seconds, once. The clock is Jest's: nothing here waits.

import "reflect-metadata";
import { Container, injectable } from "../../di/inversify";
import { METADATA_KEY } from "../../di/binding-decorator/constants";
import { Logger } from "../../provider/logger/logger.provider";
import { LifecycleRegistry } from "../lifecycle-registry";

const after = (ms: number) => () =>
  new Promise<void>((next) => setTimeout(next, ms));
const never = () => new Promise<void>(() => undefined);

describe("a bootstrap() that takes long", () => {
  let provided: unknown;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    provided = Reflect.getMetadata(METADATA_KEY.provide, Reflect);
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    Reflect.defineMetadata(METADATA_KEY.provide, provided ?? [], Reflect);
    jest.restoreAllMocks();
  });

  /** Start providers with these `bootstrap()`s, by class name. */
  function start(hooks: Record<string, () => unknown>): Promise<void> {
    const container = new Container();
    const classes = Object.entries(hooks).map(([name, bootstrap]) => {
      const Provider = { [name]: class {} }[name];
      injectable()(Provider);
      Object.assign(Provider.prototype, { bootstrap });
      container.bind(Provider).toSelf().inSingletonScope();
      return Provider;
    });
    Reflect.defineMetadata(
      METADATA_KEY.provide,
      classes.map((implementationType) => ({ implementationType })),
      Reflect,
    );
    const registry = new LifecycleRegistry(container);
    registry.discover();
    return registry.executeBootstrap();
  }
  const named = (): Array<string> =>
    warn.mock.calls.map(([line]) => String(/waits for (\w+):/.exec(line)?.[1]));

  it("is named after 10 seconds, once, as something the start waits for", async () => {
    let started = false;
    const waiting = start({ Database: after(60_000) }).then(
      () => (started = true),
    );

    await jest.advanceTimersByTimeAsync(9_999);
    expect(warn).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(warn.mock.calls).toEqual([
      [
        "The start waits for Database: its bootstrap() is still running after 10 seconds. " +
          "It has not failed, and the start goes on when it ends. " +
          "If it never does, look in it for a connection or a promise without a timeout.",
        "lifecycle-registry",
      ],
    ]);
    await jest.advanceTimersByTimeAsync(49_999);
    expect(started).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await waiting;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("is named beside others that take long, and those that ended are not", async () => {
    void start({
      Cache: never,
      Mail: after(9_000),
      Plain: () => undefined,
      Queue: never,
    });
    await jest.advanceTimersByTimeAsync(3_600_000);
    expect(named()).toEqual(["Cache", "Queue"]);
  });

  it("is named when it gives something else with a then(), too", async () => {
    void start({ Thenable: () => ({ then: () => undefined }) });
    await jest.advanceTimersByTimeAsync(10_000);
    expect(named()).toEqual(["Thenable"]);
  });

  it.each<[string, Record<string, () => unknown>]>([
    ["ends", { Fast: after(5) }],
    ["fails", { Failing: () => after(5)().then(() => Promise.reject("busy")) }],
    [
      "waits, while another fails",
      { Slow: never, Failing: () => Promise.reject("busy") },
    ],
    [
      "waits, while another throws",
      {
        Slow: never,
        Failing: () => {
          throw new Error("busy");
        },
      },
    ],
  ])("leaves no timer when it %s before that", async (_, hooks) => {
    const settled = start(hooks).catch(() => "failed");
    await jest.advanceTimersByTimeAsync(5);
    await settled;
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(warn).not.toHaveBeenCalled();
  });

  it("sets one timer for all, which does not keep the process alive", async () => {
    const set = jest.spyOn(global, "setTimeout");
    void start({ Cache: never, Queue: never });
    expect(set).toHaveBeenCalledTimes(1);
    expect((set.mock.results[0].value as NodeJS.Timeout).hasRef()).toBe(false);
  });

  it("sets none when no provider has one that is asynchronous", async () => {
    const set = jest.spyOn(global, "setTimeout");
    await start({});
    await start({ Plain: () => undefined });
    expect(set).not.toHaveBeenCalled();
  });
});
