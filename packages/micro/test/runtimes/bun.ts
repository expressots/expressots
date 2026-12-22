/** Loaded before each file on Bun, whose test runner has Jest's globals already. */
import * as runner from "bun:test";
import { withSkips } from "./skips.mjs";

const { it } = runner;
const named = Object.assign(withSkips(it, "bun"), { each: it.each.bind(it), skip: it.skip });

// Bun gives each test file its globals from "bun:test", and its own "vitest".
runner.mock.module("bun:test", () => ({ ...runner, it: named }));
runner.mock.module("vitest", () => ({ ...runner, it: named }));
