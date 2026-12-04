import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// The suite is the package's own test/behaviour.spec.ts, the file Jest runs
// on Node. Here it runs inside workerd against the built ESM output, which is
// what a Worker project installs.
export default defineConfig({
  root: here("."),
  resolve: {
    alias: {
      "@expressots/micro": here("../../lib/esm/index.mjs"),
    },
  },
  test: {
    dir: here(".."),
    include: ["behaviour.spec.ts"],
    globals: true,
  },
  plugins: [
    cloudflareTest({
      miniflare: { compatibilityDate: "2026-07-29" },
    }),
  ],
});
