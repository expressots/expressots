/**
 * A failing `@postConstruct` hook is always an error, whatever it throws: a
 * provider whose hook failed is not ready.
 */

import "reflect-metadata";
import { Container, injectable, postConstruct } from "../inversify";

type ErrorWithCause = Error & { cause: unknown };

function containerWith(hook: () => unknown): {
  container: Container;
  Database: new () => object;
} {
  @injectable()
  class Database {
    @postConstruct()
    public connect(): unknown {
      return hook();
    }
  }
  const container = new Container();
  container.bind(Database).toSelf();
  return { container, Database };
}

const PREFIX = "@postConstruct error in class Database: ";
const original = new TypeError("no host");
const noText = Object.create(null) as object;

const cases: Array<[string, unknown, string]> = [
  ["an Error", original, "no host"],
  ["a string", "no host", "no host"],
  ["undefined", undefined, "undefined"],
  ["null", null, "null"],
  ["a symbol", Symbol("down"), "Symbol(down)"],
  [
    "an object without a text",
    noText,
    "it threw an object that is not an Error, see the cause",
  ],
  // An Error of another realm, as in Jest or node:vm, is not an instanceof.
  ["an object with a message", { message: "no host" }, "no host"],
];

describe("a @postConstruct hook that fails", () => {
  it.each(cases)("is refused when it throws %s", (_, thrown, reason) => {
    const { container, Database } = containerWith(() => {
      throw thrown;
    });

    let error: ErrorWithCause | undefined;
    try {
      container.get(Database);
    } catch (e) {
      error = e as ErrorWithCause;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toBe(PREFIX + reason);
    expect(error).toHaveProperty("cause", thrown);
  });

  it.each(cases)(
    "is refused when it rejects with %s",
    async (_, thrown, reason) => {
      const { container, Database } = containerWith(() =>
        Promise.reject(thrown),
      );

      const error = await container.getAsync(Database).then(
        () => undefined,
        (e: ErrorWithCause) => e,
      );

      expect(error).toBeInstanceOf(Error);
      expect(error?.message).toBe(PREFIX + reason);
      expect(error).toHaveProperty("cause", thrown);
    },
  );

  it("still gives the instance when the hook works", async () => {
    const sync = containerWith(() => "ignored");
    const later = containerWith(() => Promise.resolve("ignored"));

    expect(sync.container.get(sync.Database)).toBeInstanceOf(sync.Database);
    expect(await later.container.getAsync(later.Database)).toBeInstanceOf(
      later.Database,
    );
  });
});
