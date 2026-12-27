import type { Request } from "express";
import { Logger } from "../provider/logger/logger.provider.js";
import { AppError } from "./app-error.js";
import { logRefusedRequest } from "./log-refused.js";

/** The warnings that a refused request writes to the log. */
function logged(error: unknown, nodeEnv: string): Array<string> {
  const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    const request = { method: "POST", originalUrl: "/orders?token=s3cret" };
    logRefusedRequest(error, request as Request);
    // Only the text and the name of the logger: no data and no error.
    return warn.mock.calls.map((call) => {
      expect(call).toEqual([expect.any(String), "error-handler"]);
      return call[0];
    });
  } finally {
    process.env.NODE_ENV = before;
    warn.mockRestore();
  }
}

const refusal = (message: string, members: object) =>
  Object.assign(new Error(message), { status: 400, expose: true }, members);

describe("logRefusedRequest", () => {
  const broken = refusal(`Unexpected token 'o', "{"card": 4111 o"...`, {
    type: "entity.parse.failed",
    body: '{"card": 4111 oops',
  });

  it("leaves the parser's message about a broken body out in production", () => {
    const [line, ...others] = logged(broken, "production");
    expect(others).toEqual([]);
    expect(line).toContain(
      "Refused POST /orders with 400: entity.parse.failed",
    );
    expect(line).not.toMatch(/4111|Unexpected|s3cret/);
  });

  it("has that message in development", () => {
    const [line, ...others] = logged(broken, "development");
    expect(others).toEqual([]);
    expect(line).toContain("entity.parse.failed: Unexpected token");
  });

  it.each(["production", "development"])(
    "is one short line with the message of verify, and no stack (%s)",
    (nodeEnv) => {
      const error = refusal(`No signature\nat once\u2028${"x".repeat(999)}`, {
        type: "entity.verify.failed",
        body: Buffer.from("{}"),
        details: { key: "s3cret" },
      });
      const [line, ...others] = logged(error, nodeEnv);
      expect(others).toEqual([]);
      expect(line).toContain("entity.verify.failed: No signature at once x");
      expect(line).not.toMatch(/s3cret|log-refused/);
      expect(line).not.toMatch(/[\n\u2028]/);
      expect(line.length).toBeLessThan(400);
    },
  );

  it("does not log what the application answers itself", () => {
    expect(logged(new AppError("Closed", 409), "development")).toEqual([]);
    expect(logged(new Error("Broken"), "development")).toEqual([]);
  });
});
