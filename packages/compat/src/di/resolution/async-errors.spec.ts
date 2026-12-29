/**
 * A creation that fails asynchronously: whoever handles the promise that the
 * container handed out has handled the error. Node reports it only when nobody
 * does. The error of a promise that the container did not hand out is logged.
 */

import "reflect-metadata";
import { runApart } from "../../../test/support/run-apart";
import { Container, inject, injectable } from "../inversify";

const DB = Symbol("db");

/** Time for Node to report a rejection. Jest fails the test when it does. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 5));

const later = <T>(value: T | Error, ms = 1): Promise<T> =>
  new Promise((resolve, reject) =>
    setTimeout(
      () => (value instanceof Error ? reject(value) : resolve(value)),
      ms,
    ),
  );

describe("a creation that fails asynchronously", () => {
  const down = new Error("database is down");

  function failingOnce(): { container: Container; create: jest.Mock } {
    const create = jest
      .fn()
      .mockImplementationOnce(() => later(down))
      .mockImplementation(() => later("connected"));
    const container = new Container();
    container.bind(DB).toDynamicValue(create).inSingletonScope();
    return { container, create };
  }

  it("gives a singleton's error to the caller only, and tries again", async () => {
    const { container, create } = failingOnce();

    const both = [container.getAsync(DB), container.getAsync(DB)];
    await expect(both[0]).rejects.toBe(down);
    await expect(both[1]).rejects.toBe(down);
    expect(create).toHaveBeenCalledTimes(1);

    await expect(container.getAsync(DB)).resolves.toBe("connected");
    expect(container.get(DB)).toBe("connected");
    expect(create).toHaveBeenCalledTimes(2);
    await settle();
  });

  it("can try again at once, in the handler of the error", async () => {
    const { container } = failingOnce();

    await expect(
      container.getAsync(DB).catch(() => container.getAsync(DB)),
    ).resolves.toBe("connected");
  });

  it("gives it to the caller of a class that depends on the singleton", async () => {
    @injectable()
    class Users {
      constructor(@inject(DB) public readonly db: string) {}
    }
    const { container } = failingOnce();
    container.bind(Users).toSelf().inSingletonScope();

    await expect(container.getAsync(Users)).rejects.toBe(down);
    expect((await container.getAsync(Users)).db).toBe("connected");
    await settle();
  });

  it("is not started in a custom scope, which is refused", async () => {
    const create = jest.fn(() => later("connected"));
    const container = new Container();
    container.bind(DB).toDynamicValue(create).inScope("batch");

    // The rejection is the caller's to handle, as for a singleton.
    const db = container.getAsync(DB);
    await expect(db).rejects.toMatchObject({ code: "EXP4013" });
    expect(create).not.toHaveBeenCalled();
    await settle();
  });

  it("does not make a constant null when its activation fails", async () => {
    const container = new Container();
    const activate = jest
      .fn()
      .mockImplementationOnce(() => later(down))
      .mockImplementation((_context, value) => value);
    container.bind(DB).toConstantValue("constant").onActivation(activate);

    await expect(container.getAsync(DB)).rejects.toBe(down);
    await expect(container.getAsync(DB)).resolves.toBe("constant");
    await settle();
  });

  it("gives a property's error to the caller while the constructor waits", async () => {
    @injectable()
    class Users {
      @inject(DB) public readonly db!: string;
      constructor(@inject("slow") public readonly slow: string) {}
    }
    const { container } = failingOnce();
    container.bind("slow").toDynamicValue(() => later("slow", 20));
    container.bind(Users).toSelf();

    await expect(container.getAsync(Users)).rejects.toBe(down);
    await settle();
    expect(await container.getAsync(Users)).toMatchObject({
      slow: "slow",
      db: "connected",
    });
  });

  it("is not reported a second time by an unbind() that was refused", async () => {
    const { container } = failingOnce();

    const db = container.getAsync(DB);
    expect(() => container.unbind(DB)).toThrow("Attempting to unbind");

    await expect(db).rejects.toBe(down);
    await settle();
  });

  // Jest keeps the real process from a test, so these run on the built package
  // in one of their own. Each prints what Node reports and what is logged.
  describe("is reported once", () => {
    const reported = (script: string): Array<string> =>
      JSON.parse(
        runApart(`
          const { Container } = require("./lib/cjs/di/inversify.js");
          const reported = [];
          process.on("unhandledRejection", (e) => reported.push(e.message));
          console.error = (what, e) => reported.push("logged: " + e.message);
          process.on("exit", () => console.log(JSON.stringify(reported)));
          const container = new Container();
          const bind = (create) =>
            container.bind("db").toDynamicValue(create).inSingletonScope();
          const fail = async () => { throw new Error("database is down"); };
          const refused = (act) => {
            try { act(); } catch { return; }
            throw new Error("not refused");
          };
          ${script}`),
      );

    it("by Node when nobody handles the promise of getAsync()", () => {
      expect(reported(`bind(fail); container.getAsync("db");`)).toEqual([
        "database is down",
      ]);
    }, 130_000);

    it("by Node when one of two callers does not handle it", () => {
      expect(
        reported(`
          bind(fail);
          container.getAsync("db").catch(() => {});
          container.getAsync("db");`),
      ).toEqual(["database is down"]);
    }, 130_000);

    it("in the log when get() refuses the singleton and drops its promise", () => {
      expect(
        reported(`bind(fail); refused(() => container.get("db"));`),
      ).toEqual(["logged: database is down"]);
    }, 130_000);

    it("in the log when a deactivation fails after an unbind() that was refused", () => {
      expect(
        reported(`
          bind(async () => ({})).onDeactivation(() => {
            throw new Error("cannot close");
          });
          container.getAsync("db");
          refused(() => container.unbind("db"));`),
      ).toEqual([expect.stringMatching(/^logged: .*cannot close/)]);
    }, 130_000);

    it("in the log when get() and unbind() were refused beside a caller", () => {
      expect(
        reported(`
          bind(fail);
          container.getAsync("db").catch(() => {});
          refused(() => container.get("db"));
          refused(() => container.unbind("db"));`),
      ).toEqual(["logged: database is down"]);
    }, 130_000);

    it("and not when every caller handles it", () => {
      expect(
        reported(`
          bind(fail);
          container.getAsync("db").catch(() => {});
          container.getAsync("db").catch(() => {});
          refused(() => container.unbind("db"));`),
      ).toEqual([]);
    }, 130_000);
  });
});
