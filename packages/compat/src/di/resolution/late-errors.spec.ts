/**
 * The caller gets the first error. A dependency that fails after it is
 * logged, once. Jest fails a test that leaves a rejection unhandled.
 */

import "reflect-metadata";
// Loading it gives the container the Logger.
import "../../diagnostics/dev-warning";
import { Logger } from "../../provider/logger/logger.provider";
import {
  Container,
  inject,
  injectable,
  multiInject,
  postConstruct,
} from "../inversify";

const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 15));
const failLater = (message: string, ms = 1): Promise<never> =>
  new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms));
const failNow = (message: string) => (): never => {
  throw new Error(message);
};

const LATE = "A dependency failed after another one had failed already";
const SYNC =
  "An asynchronous dependency failed after it was asked for synchronously";

let container: Container;
let logged: jest.SpyInstance;

beforeEach(() => {
  container = new Container();
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation();
});
afterEach(() => jest.restoreAllMocks());

const messages = (): Array<string> =>
  logged.mock.calls.map(([, , error]) => (error as Error).message);
const getAsync = async (id: string): Promise<unknown> => container.getAsync(id);

describe("a dependency that fails after another one", () => {
  it("is logged for a constructor and for a property", async () => {
    @injectable()
    class Users {
      constructor(@inject("db") readonly db: unknown) {}
      @inject("cache") readonly cache: unknown;
      @inject("config") readonly config: unknown;
    }
    container.bind("db").toDynamicValue(() => failLater("db"));
    container.bind("cache").toDynamicValue(() => failLater("cache", 3));
    container.bind("config").toDynamicValue(failNow("no config"));
    container.bind("users").to(Users);

    await expect(getAsync("users")).rejects.toThrow("no config");
    await settle();

    expect(messages()).toEqual(["db", "cache"]);
    expect(logged.mock.calls[0].slice(0, 2)).toEqual([LATE, "container"]);
  });

  it("is logged for an activation and for @postConstruct()", async () => {
    @injectable()
    class Queue {
      @postConstruct() connect(): Promise<void> {
        return failLater("queue");
      }
    }
    @injectable()
    class Jobs {
      constructor(
        @inject("queue") readonly queue: unknown,
        @inject("db") readonly db: unknown,
        @inject("config") readonly config: unknown,
      ) {}
    }
    container.bind("queue").to(Queue);
    container
      .bind("db")
      .toDynamicValue(() => ({}))
      .onActivation(() => failLater("db", 3));
    container.bind("config").toDynamicValue(failNow("no config"));
    container.bind("jobs").to(Jobs);

    await expect(getAsync("jobs")).rejects.toThrow("no config");
    await settle();

    expect(messages()).toEqual([
      "@postConstruct error in class Queue: queue",
      "db",
    ]);
  });

  it("is logged once when several depend on it", async () => {
    @injectable()
    class Repository {
      constructor(@inject("db") readonly db: unknown) {}
    }
    @injectable()
    class Inner {
      constructor(
        @inject("db") readonly db: unknown,
        @inject("config") readonly config: unknown,
      ) {}
    }
    @injectable()
    class Outer {
      constructor(
        @inject("db") readonly db: unknown,
        @inject("repository") readonly repository: unknown,
        @inject("inner") readonly inner: unknown,
      ) {}
    }
    const down = new Error("db is down");
    const create = (): Promise<never> =>
      new Promise((_, reject) => setTimeout(() => reject(down), 1));
    container.bind("db").toDynamicValue(create).inSingletonScope();
    container.bind("config").toDynamicValue(failNow("no config"));
    container.bind("repository").to(Repository);
    container.bind("inner").to(Inner);
    container.bind("outer").to(Outer);

    await expect(getAsync("outer")).rejects.toThrow("no config");
    await settle();
    expect(messages()).toEqual(["db is down"]);

    // The same error object again, for the next caller.
    await expect(getAsync("outer")).rejects.toThrow("no config");
    await settle();
    expect(messages()).toEqual(["db is down", "db is down"]);
  });

  it("is logged for the bindings of one @multiInject()", async () => {
    @injectable()
    class All {
      constructor(@multiInject("part") readonly parts: unknown) {}
    }
    container.bind("part").toDynamicValue(() => failLater("first"));
    container.bind("part").toDynamicValue(() => failLater("second", 3));
    container.bind("part").toDynamicValue(failNow("third"));
    container.bind("all").to(All);

    await expect(getAsync("all")).rejects.toThrow("third");
    await settle();

    expect(messages()).toEqual(["first", "second"]);
  });

  it("does not become an error of its own when the log fails", async () => {
    logged.mockImplementation(failNow("the log is full"));
    const printed = jest.spyOn(console, "error").mockImplementation();
    container.bind("part").toDynamicValue(() => failLater("first"));
    container.bind("part").toDynamicValue(failNow("second"));

    expect(() => container.getAll("part")).toThrow("second");
    await settle();

    expect(printed).toHaveBeenCalledWith(LATE);
  });
});

describe("a dependency that fails late after another one failed late", () => {
  const bind = (id: string, ms: number): void => {
    container.bind(id).toDynamicValue(() => failLater(id, ms));
  };

  it("is logged for a constructor and for a property", async () => {
    @injectable()
    class Users {
      constructor(
        @inject("db") readonly db: unknown,
        @inject("mail") readonly mail: unknown,
      ) {}
      @inject("cache") readonly cache: unknown;
    }
    bind("db", 4);
    bind("mail", 1);
    bind("cache", 7);
    container.bind("users").to(Users);

    await expect(getAsync("users")).rejects.toThrow("mail");
    // The caller has the first error before the others exist.
    expect(messages()).toEqual([]);
    await settle();

    expect(messages()).toEqual(["db", "cache"]);
    expect(logged.mock.calls[0].slice(0, 2)).toEqual([LATE, "container"]);
  });

  it("is logged for one @multiInject() and what is beside it", async () => {
    @injectable()
    class All {
      constructor(
        @multiInject("part") readonly parts: unknown,
        @inject("db") readonly db: unknown,
      ) {}
    }
    bind("part", 1);
    bind("part", 4);
    bind("db", 7);
    container.bind("all").to(All);

    await expect(getAsync("all")).rejects.toThrow("part");
    await settle();

    expect(messages()).toEqual(["part", "db"]);
  });

  it("is logged for getAllAsync()", async () => {
    bind("part", 1);
    bind("part", 4);

    await expect(container.getAllAsync("part")).rejects.toThrow("part");
    await settle();

    expect(messages()).toEqual(["part"]);
  });

  it("is logged when it fails with undefined", async () => {
    container.bind("part").toDynamicValue(() => failLater("first"));
    container
      .bind("part")
      .toDynamicValue(() => new Promise((_, no) => setTimeout(no, 4)));

    await expect(container.getAllAsync("part")).rejects.toThrow("first");
    await settle();

    expect(logged.mock.calls).toEqual([[LATE, "container", undefined]]);
  });

  it("is not logged when it is the error the caller got", async () => {
    @injectable()
    class Repository {
      constructor(@inject("db") readonly db: unknown) {}
    }
    @injectable()
    class Users {
      constructor(
        @inject("repository") readonly repository: unknown,
        @inject("db") readonly db: unknown,
      ) {}
    }
    container
      .bind("db")
      .toDynamicValue(() => failLater("db"))
      .inSingletonScope();
    container.bind("repository").to(Repository);
    container.bind("users").to(Users);

    await expect(getAsync("users")).rejects.toThrow("db");
    await settle();

    expect(logged).not.toHaveBeenCalled();
  });
});

describe("an asynchronous dependency asked for synchronously", () => {
  it.each<[string, () => unknown]>([
    ["get()", () => container.get("part")],
    ["getAll()", () => container.getAll("part")],
  ])("is logged when it fails after %s", async (_name, get) => {
    container.bind("part").toDynamicValue(() => failLater("late"));

    expect(get).toThrow("it has asynchronous dependencies");
    await settle();

    expect(messages()).toEqual(["late"]);
    expect(logged.mock.calls[0].slice(0, 2)).toEqual([SYNC, "container"]);
  });

  it("logs nothing when it succeeds", async () => {
    container.bind("part").toDynamicValue(async () => "ready");
    expect(() => container.get("part")).toThrow("asynchronous dependencies");
    await settle();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("a deactivation that fails late", () => {
  const bind = (deactivate: () => void | Promise<void>): void => {
    container
      .bind("part")
      .toDynamicValue(() => ({}))
      .inSingletonScope()
      .onDeactivation(deactivate);
  };

  it.each<[string, () => Promise<void>]>([
    ["unbindAsync()", () => container.unbindAsync("part")],
    ["unbindAllAsync()", () => container.unbindAllAsync()],
  ])("is logged when another one of %s threw", async (_name, unbind) => {
    bind(() => failLater("first"));
    bind(() => failLater("second", 3));
    bind(failNow("third"));
    container.getAll("part");

    await expect(unbind()).rejects.toThrow("third");
    await settle();

    expect(messages()).toEqual([
      expect.stringContaining("first"),
      expect.stringContaining("second"),
    ]);
  });

  it("is logged when another one had failed late too", async () => {
    bind(() => failLater("first"));
    bind(() => failLater("second", 4));
    container.getAll("part");

    await expect(container.unbindAsync("part")).rejects.toThrow("first");
    await settle();

    expect(messages()).toEqual([expect.stringContaining("second")]);
  });

  it.each<[string, () => void]>([
    ["unbind()", () => container.unbind("part")],
    ["unbindAll()", () => container.unbindAll()],
  ])("is logged after %s", async (_name, unbind) => {
    bind(() => failLater("late"));
    container.get("part");

    expect(unbind).toThrow("Attempting to unbind dependency with asynchronous");
    await settle();

    expect(messages()).toEqual([expect.stringContaining("late")]);
  });
});
