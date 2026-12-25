import { frameworkErrorCodes } from "./error-codes";
import { FrameworkError, formatFrameworkError } from "./framework-error";

describe("formatFrameworkError", () => {
  it("puts the summary alone on the first line and the code last", () => {
    const message = formatFrameworkError("Something is not bound", "EXP1001");

    expect(message).toBe("Something is not bound\n  Code: EXP1001");
  });

  it("adds each detail on its own labelled line, in a fixed order", () => {
    const message = formatFrameworkError("Mailer is not bound", "EXP1001", {
      fix: "add @provide(Mailer).",
      why: "nothing provides it.",
      dependencyChain: ["AppController", "UserService", "Mailer"],
      requestedBy: "UserService (constructor argument 0)",
    });

    expect(message.split("\n")).toEqual([
      "Mailer is not bound",
      "  Requested by: UserService (constructor argument 0)",
      "  Dependency chain: AppController --> UserService --> Mailer",
      "  Why: nothing provides it.",
      "  Fix: add @provide(Mailer).",
      "  Code: EXP1001",
    ]);
  });

  it("leaves out details that were not given", () => {
    const message = formatFrameworkError("Mailer is not bound", "EXP1001", {
      dependencyChain: [],
      fix: "add @provide(Mailer).",
    });

    expect(message).toBe(
      "Mailer is not bound\n  Fix: add @provide(Mailer).\n  Code: EXP1001",
    );
  });
});

describe("FrameworkError", () => {
  it("is an Error whose message is the formatted text", () => {
    const error = new FrameworkError("Mailer is not bound", "EXP1001", {
      fix: "add @provide(Mailer).",
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("FrameworkError");
    expect(error.message).toBe(
      "Mailer is not bound\n  Fix: add @provide(Mailer).\n  Code: EXP1001",
    );
  });

  it("exposes the code and the details as data", () => {
    const error = new FrameworkError("Mailer is not bound", "EXP1001", {
      requestedBy: "MailController (constructor argument 0)",
    });

    expect(error.code).toBe("EXP1001");
    expect(error.details).toEqual({
      requestedBy: "MailController (constructor argument 0)",
    });
  });
});

describe("frameworkErrorCodes", () => {
  it("names every code EXP followed by four digits", () => {
    for (const code of Object.keys(frameworkErrorCodes)) {
      expect(code).toMatch(/^EXP[1-4]\d{3}$/);
    }
  });

  it("gives every code a title and a one-sentence summary", () => {
    for (const info of Object.values(frameworkErrorCodes)) {
      expect(info.title.length).toBeGreaterThan(0);
      expect(info.summary.endsWith(".")).toBe(true);
    }
  });
});
