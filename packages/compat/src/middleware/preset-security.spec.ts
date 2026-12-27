import "reflect-metadata";
import { Middleware } from "./middleware-service";
import type { SecurityConfig } from "./middleware-config";

/** What applyPreset() gives to security(). */
function applied(
  preset: string | SecurityConfig,
  security?: SecurityConfig | boolean,
): unknown {
  const middleware = new Middleware();
  // Its parsers come from Express, which this package does not have.
  jest.spyOn(middleware, "parse").mockImplementation();
  const spy = jest.spyOn(middleware, "security").mockImplementation();
  if (typeof preset !== "string") {
    middleware.definePreset("own", { security: preset });
  }
  middleware.applyPreset(
    typeof preset === "string" ? preset : "own",
    security === undefined ? undefined : { security },
  );
  return spy.mock.calls[0]?.[0];
}

describe("the security in the overrides of a preset", () => {
  it("keeps every setting it does not name", () => {
    expect(applied("api", { cors: { origin: "https://a.example" } })).toEqual({
      headers: "helmet",
      cors: { origin: "https://a.example" },
      rateLimit: { windowMs: 60000, max: 100 },
    });
  });

  it("replaces a setting as a whole, so none of the preset's stay beside it", () => {
    const strict = { cors: { origin: false, credentials: true } };
    expect(applied(strict, { cors: { origin: "https://a.example" } })).toEqual({
      cors: { origin: "https://a.example" },
    });
  });

  it("switches off what is false, and takes undefined for not given", () => {
    expect(applied("api", { rateLimit: false, cors: undefined })).toMatchObject(
      {
        headers: "helmet",
        cors: { methods: expect.any(Array) },
        rateLimit: false,
      },
    );
    expect(applied("api", false)).toBeUndefined();
  });
});
