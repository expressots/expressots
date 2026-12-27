import { describe, expect, it } from "vitest";
import type { AddMiddlewareOptions, GeneratedCode } from "../types/index.js";
import { addMiddleware } from "./add-middleware.js";

const all = (result: GeneratedCode): string =>
  JSON.stringify([result.files, result.nextSteps, result.summary]);

const EVERY: AddMiddlewareOptions[] = [
  { type: "auth" },
  { type: "auth", options: { strategy: "api-key" } },
  { type: "cors" },
  { type: "rate-limit" },
  { type: "rate-limit", route: "/sign-in" },
  { type: "logging" },
  { type: "validation" },
  { type: "custom", name: "tenant" },
  { type: "custom", name: "tenant", route: "/tenants" },
];

describe("addMiddleware", () => {
  it.each(EVERY)(
    "$type $options $route: names only packages an application has",
    (options) => {
      const imports = [
        ...all(addMiddleware(options)).matchAll(/ from \\"([^"\\]+)\\"/g),
      ].map((m) => m[1]);

      for (const name of imports.filter((from) => !from.startsWith("."))) {
        expect([
          "@expressots/core",
          "@expressots/adapter-express",
          "express",
          "express-rate-limit",
          "jsonwebtoken",
        ]).toContain(name);
      }
    },
  );

  it("auth: verifies a JWT of the Authorization header", () => {
    const { files } = addMiddleware({ type: "auth" });
    const [{ path, content }] = files;

    expect(path).toBe("src/auth/jwt-auth.provider.ts");
    expect(content).toContain("jwt.verify(token, this.secret, {");
    expect(content).toContain('algorithms: ["HS256"]');
    expect(content).toContain('audience: "access"');
    expect(content).not.toMatch(/query|cookie/i);
  });

  it("auth: refuses every token of another strategy until verify() is written", () => {
    const { files, summary } = addMiddleware({
      type: "auth",
      options: { strategy: "api-key" },
    });

    expect(files[0].path).toBe("src/auth/api-key-auth.provider.ts");
    expect(files[0].content).toContain(
      "Write ApiKeyAuthProvider.verify() in src/auth/api-key-auth.provider.ts",
    );
    expect(summary).toContain("refuses every token until you write verify()");
  });

  it.each(["auth", "Auth"])(
    "auth: the name %j does not hide the interface",
    (name) => {
      expect(addMiddleware({ type: "auth", name }).files[0].content).toContain(
        "export class JwtAuthProvider implements AuthProvider",
      );
    },
  );

  it.each([
    ["cors", "cors: {", "rateLimit: {"],
    ["rate-limit", "rateLimit: {", "cors: {"],
  ] as const)(
    "%s: sets it alone, and says that origins have to be named (EXP4021)",
    (type, own, other) => {
      const result = addMiddleware({ type });
      const code = result.nextSteps?.map((step) => step.code ?? "").join();

      expect(result.files).toEqual([]);
      expect(code).toContain(own);
      expect(code).not.toContain(other);
      expect(all(result)).toContain("https://app.example.com");
      expect(all(result)).toContain("EXP4021");
      expect(all(result)).toContain("merged with the preset's settings");
      expect(all(result)).not.toContain("EXP4010");
      expect(all(result)).not.toContain("credentials: true");
    },
  );

  it.each(["*", true])(
    "cors: refuses credentials for the origin %j",
    (origin) => {
      expect(() =>
        addMiddleware({ type: "cors", options: { origin, credentials: true } }),
      ).toThrow("EXP4005");
    },
  );

  it("refuses a type it does not know, and says which ones it knows", () => {
    expect(() => addMiddleware({ type: "csrf" as never })).toThrow(
      "Use auth, cors, rate-limit",
    );
  });
});
