import type { SessionConfig } from "./middleware-config";
import { refuseMissingSecret } from "./session-secret";

const messageOf = (config: object): string | undefined => {
  try {
    refuseMissingSecret(config as SessionConfig);
    return undefined;
  } catch (error) {
    expect(error).toMatchObject({ code: "EXP4023" });
    return (error as Error).message;
  }
};

describe.each(["cookie", "store"])("the secret of type %s", (type) => {
  it.each([
    [{}, "`secret` is missing"],
    [{ secret: null }, "`secret` is missing"],
    [{ secret: "" }, "`secret` is empty"],
    [{ secret: "  " }, "`secret` is empty"],
    [{ secret: [] }, "the list `secret` is empty"],
    [{ secret: ["a", undefined] }, "entry 2 of the list `secret` is empty"],
    [{ secret: ["", "b"] }, "entry 1 of the list `secret` is empty"],
  ])("%j is refused: %s", (config, what) => {
    const message = messageOf({ type, ...config });
    expect(message).toContain(what);
    expect(message).toContain("SESSION_SECRET");
  });

  it.each([{ secret: "a" }, { secret: ["a", "b"] }])("%j is accepted", (c) => {
    expect(messageOf({ type, ...c })).toBeUndefined();
  });
});

describe("`keys` of type cookie", () => {
  it("are checked in place of `secret`", () => {
    expect(messageOf({ type: "cookie", keys: ["k"] })).toBeUndefined();
    expect(messageOf({ type: "cookie", secret: "a", keys: [] })).toContain(
      "the list `keys` is empty",
    );
    expect(
      messageOf({ type: "cookie", secret: "a", keys: ["k", ""] }),
    ).toContain("entry 2 of the list `keys` is empty");
  });

  it("do not stand in for the secret of type store", () => {
    expect(messageOf({ type: "store", keys: ["k"] })).toContain("missing");
  });
});
