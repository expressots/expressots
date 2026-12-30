import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Logger } from "../provider/logger/logger.provider";
import type { SessionConfig } from "./middleware-config";
import { sessionSecrets } from "./session-secret";

const messageOf = (config: object): string | undefined => {
  try {
    sessionSecrets(config as SessionConfig);
    return undefined;
  } catch (error) {
    expect(error).toMatchObject({ code: "EXP4023" });
    return (error as Error).message;
  }
};

let warned: jest.SpyInstance;
beforeEach(() => {
  resetDevWarnings();
  warned = jest
    .spyOn(Logger.prototype, "warn")
    .mockImplementation(() => undefined);
});
afterEach(() => warned.mockRestore());

describe.each(["cookie", "store"])("the secret of type %s", (type) => {
  it.each([
    [{ secret: null }, "`secret` is missing"],
    [{ secret: "" }, "`secret` is empty"],
    [{ secret: "  " }, "`secret` is empty"],
    [{ secret: [] }, "the list `secret` is empty"],
    [{ secret: ["", "b"] }, "entry 1 of the list `secret` is empty"],
  ])("%j is refused: %s", (config, what) => {
    const message = messageOf({ type, ...config });
    expect(message).toContain(what);
    expect(message).toContain("SESSION_SECRET");
  });

  it.each([
    [{ secret: "a" }, ["a"]],
    [{ secret: ["a", "b"] }, ["a", "b"]],
  ])("%j is used as it is", (config, secrets) => {
    expect(sessionSecrets({ type, ...config } as SessionConfig)).toEqual(
      secrets,
    );
    expect(warned).not.toHaveBeenCalled();
  });

  it.each([
    [
      ["a", undefined, "b"],
      ["a", "b"],
    ],
    [["a", " "], ["a"]],
  ])("%j starts without its empty entry, and says so", (secret, secrets) => {
    expect(
      sessionSecrets({ type, secret } as unknown as SessionConfig),
    ).toEqual(secrets);
    expect(warned).toHaveBeenCalledTimes(1);
    const text = String(warned.mock.calls[0][0]);
    expect(text).toContain("Entry 2 of the list `secret`");
    expect(text).toContain("Code: EXP4023");
  });
});

describe("a `secret` that is left out", () => {
  it("is refused for the type cookie", () => {
    expect(messageOf({ type: "cookie" })).toContain("`secret` is missing");
  });

  it.each([{}, { secret: undefined }, { keys: ["k"] }])(
    "%j starts for the type store, and says so",
    (config) => {
      expect(
        sessionSecrets({
          type: "store",
          ...config,
        } as unknown as SessionConfig),
      ).toBeUndefined();
      expect(warned).toHaveBeenCalledTimes(1);
      const text = String(warned.mock.calls[0][0]);
      expect(text).toContain('Sessions of the type "store" have no `secret`');
      expect(text).toContain("set `secret` in session()");
      expect(text).toContain("Code: EXP4023");
    },
  );
});

describe("`keys` of type cookie", () => {
  it("that are an object, such as a Keygrip, stay what they are", () => {
    const keys = { sign: () => "", verify: () => true, index: () => 0 };
    const config = { type: "cookie", keys } as unknown as SessionConfig;
    expect(sessionSecrets(config)).toBe(keys);
    expect(warned).not.toHaveBeenCalled();
  });

  it("are used in place of `secret`", () => {
    expect(
      sessionSecrets({ type: "cookie", secret: "a", keys: ["k", "l"] }),
    ).toEqual(["k", "l"]);
    expect(messageOf({ type: "cookie", keys: ["k"] })).toBeUndefined();
    expect(messageOf({ type: "cookie", secret: "a", keys: [] })).toContain(
      "the list `keys` is empty",
    );
  });
});
