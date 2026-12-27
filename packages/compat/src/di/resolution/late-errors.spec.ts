/**
 * One dependency throws at once while an earlier, asynchronous one is still
 * being created. The caller gets the first error. The other one comes later:
 * it is logged, and is no unhandled rejection, which would end the process.
 */

import "reflect-metadata";
// Loading it gives the container the Logger.
import "../../diagnostics/dev-warning";
import { Logger } from "../../provider/logger/logger.provider";
import { Container, inject, injectable, multiInject } from "../inversify";

const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 15));
const failLater = (message: string, ms = 1): Promise<never> =>
  new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms));
const failNow = (message: string) => (): never => {
  throw new Error(message);
};

let container: Container;
let logged: jest.SpyInstance;

beforeEach(() => {
  container = new Container();
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation();
});
afterEach(() => jest.restoreAllMocks());

const messages = (): Array<string> =>
  logged.mock.calls.map(([, , error]) => (error as Error).message);

describe("an error after another one", () => {
  it("is logged for a constructor's dependencies", async () => {
    @injectable()
    class Users {
      constructor(
        @inject("db") public readonly db: unknown,
        @inject("config") public readonly config: unknown,
      ) {}
    }
    container.bind("db").toDynamicValue(() => failLater("db is down"));
    container.bind("config").toDynamicValue(failNow("no config"));
    container.bind(Users).toSelf();

    await expect((async () => container.getAsync(Users))()).rejects.toThrow(
      "no config",
    );
    await settle();

    expect(messages()).toEqual(["db is down"]);
    expect(logged.mock.calls[0].slice(0, 2)).toEqual([
      "A dependency failed after another one had failed already",
      "container",
    ]);
  });

  it("is logged for the bindings of one @multiInject()", async () => {
    @injectable()
    class All {
      constructor(@multiInject("part") public readonly parts: unknown) {}
    }
    container.bind("part").toDynamicValue(() => failLater("first"));
    container.bind("part").toDynamicValue(() => failLater("second", 2));
    container.bind("part").toDynamicValue(failNow("third"));
    container.bind(All).toSelf();

    await expect((async () => container.getAsync(All))()).rejects.toThrow(
      "third",
    );
    await settle();

    expect(messages()).toEqual(["first", "second"]);
  });

  it.each<[string, () => Promise<void>]>([
    ["unbindAsync()", () => container.unbindAsync("part")],
    ["unbindAllAsync()", () => container.unbindAllAsync()],
  ])("is logged for the deactivations of %s", async (_name, unbind) => {
    const bind = (deactivate: () => void | Promise<void>): void => {
      container
        .bind("part")
        .toDynamicValue(() => ({}))
        .inSingletonScope()
        .onDeactivation(deactivate);
    };
    bind(() => failLater("first"));
    bind(() => failLater("second", 2));
    bind(failNow("third"));
    container.getAll("part");

    await expect(unbind()).rejects.toThrow("third");
    await settle();

    expect(messages()).toHaveLength(2);
    expect(messages()[0]).toContain("first");
    expect(messages()[1]).toContain("second");
  });

  it("is logged when each deactivation of unbindAsync() fails late", async () => {
    for (const [message, ms] of [
      ["first", 1],
      ["second", 4],
    ] as const) {
      container
        .bind("part")
        .toDynamicValue(() => ({}))
        .inSingletonScope()
        .onDeactivation(() => failLater(message, ms));
    }
    container.getAll("part");

    await expect(container.unbindAsync("part")).rejects.toThrow("first");
    await settle();

    expect(messages()).toHaveLength(1);
    expect(messages()[0]).toContain("second");
  });
});
