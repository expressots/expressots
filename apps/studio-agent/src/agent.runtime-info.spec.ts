// The environment Studio shows: what the application takes an unset NODE_ENV
// for, which v5 and v4 answer differently.

import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StudioAgent } from "./agent.js";
import type { AgentConfig } from "./types/index.js";

const dirs: Array<string> = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

function envOf(config: Partial<AgentConfig>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-env-"));
  dirs.push(dir);
  const dbPath = path.join(dir, "studio.db");
  return new StudioAgent({ dbPath, ...config }).getRuntimeInfo().env;
}

const v5 = {
  appDescription: () => ({ modules: [], routes: [], providers: [] }),
} as unknown as Partial<AgentConfig>;

describe("the environment in Studio", () => {
  it.each([undefined, ""])("is production for v5 with NODE_ENV %j", (value) => {
    vi.stubEnv("NODE_ENV", value);
    expect(envOf(v5)).toBe("production");
  });

  it("is development for v4 without NODE_ENV", () => {
    vi.stubEnv("NODE_ENV", undefined);
    expect(envOf({})).toBe("development");
  });

  it("is NODE_ENV where that is set", () => {
    vi.stubEnv("NODE_ENV", "staging");
    expect(envOf(v5)).toBe("staging");
    expect(envOf({})).toBe("staging");
  });
});
