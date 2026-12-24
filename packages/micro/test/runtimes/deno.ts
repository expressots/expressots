/**
 * Loaded before each file on Deno: the globals of Jest the spec files use,
 * over Deno's own test runner. `expect` and `jest.fn` are Jest's packages.
 */
import { createRequire } from "node:module";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "@std/testing/bdd";
import { expect } from "expect";
import { fn, spyOn } from "jest-mock";
import { withSkips } from "./skips.mjs";

// As Jest and Bun set it.
process.env.NODE_ENV ??= "test";

type Body = (...args: Array<unknown>) => unknown;
type Register = (title: string, body: Body) => unknown;

const shown = (value: unknown): string =>
  typeof value === "object" ? JSON.stringify(value) : String(value);

const withEach = (register: Register) =>
  Object.assign((title: string, body: Body) => register(title, body), {
    each: (rows: ReadonlyArray<unknown>) => (title: string, body: Body) => {
      for (const row of rows) {
        const args = Array.isArray(row) ? row : [row];
        let next = 0;
        register(
          title.replace(/%[sp]/g, () => shown(args[next++])),
          () => body(...args),
        );
      }
    },
  });

const mocks = new Map<string, () => unknown>();
const specs = createRequire(new URL("../behaviour-node.spec.ts", import.meta.url));

Object.assign(globalThis, {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe: withEach(describe as Register),
  it: Object.assign(withEach(withSkips(it, "deno")), { skip: it.skip }),
  expect,
  jest: {
    fn,
    spyOn,
    // Deno's runner has no time limit for a test; run.mjs has one for each file.
    setTimeout: () => undefined,
    // Reaches modules imported after this call: ./studio-agent.ts reads it.
    mock: (name: string, factory: () => unknown) => mocks.set(name, factory),
  },
  jestMocks: mocks,
  // For behaviour-node.spec.ts, which requires two spec files by a name without ".ts".
  require: (name: string) => specs(`${name}.ts`),
  // For held-body.spec.ts and shutdown.spec.ts, which read it.
  __dirname: new URL("../../src/node", import.meta.url).pathname,
});
