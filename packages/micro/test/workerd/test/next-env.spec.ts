/**
 * defineEnv() from @expressots/core/next with a Worker's bindings. Apart from
 * next.spec.ts, which Bun and Deno run too: only workerd has
 * `cloudflare:workers`.
 */

import { env as bindings } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { defineEnv, type StandardSchema } from "@expressots/core/next";

describe("defineEnv() on workerd", () => {
  /** Needs the queue binding of wrangler.toml, and a variable it lacks. */
  const schema = (...names: Array<string>): StandardSchema<{ JOBS: Queue }> => ({
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) => {
        const given = value as { JOBS: Queue } & Record<string, unknown>;
        const missing = names.filter((name) => !given[name]);
        return missing.length > 0
          ? { issues: missing.map((name) => ({ message: "", path: [name] })) }
          : { value: { JOBS: given.JOBS } };
      },
    },
  });

  it("checks the bindings at the top level, and keeps them usable", () => {
    expect(typeof defineEnv(schema("JOBS"), bindings).JOBS.send).toBe("function");
  });

  it("names what is missing, with a fix for Workers", () => {
    expect(() => defineEnv(schema("JOBS", "API_KEY"), bindings)).toThrow(
      /not valid: API_KEY is missing\.[^]*wrangler vars and secrets[^]*EXP4008/,
    );
  });
});
