import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// These suites run inside workerd against the built ESM package, which is what
// a Worker project installs:
// - ../behaviour.spec.ts and ../middleware.spec.ts, the files Jest runs on Node;
// - test/bindings.spec.ts, the adapter's bindings acceptance suite, against
//   src/worker.ts, the same Worker built on @expressots/micro;
// - test/next.spec.ts, the v5 API from @expressots/core/next, which runs on
//   micro and has to run wherever micro does;
// - test/testing.spec.ts, createTestApp() with a v5 application. The testing
//   entry imports Node modules, which this pool provides to every test.
export default defineConfig({
  root: here("."),
  resolve: {
    alias: {
      "@expressots/core/next": here("../../../core/lib/esm/next/index.js"),
      "@expressots/core/testing": here("../../../core/lib/esm/testing/index.js"),
      "@expressots/micro/cloudflare": here("../../lib/esm/cloudflare/index.js"),
      "@expressots/micro/middleware": here("../../lib/esm/middleware/index.js"),
      "@expressots/micro": here("../../lib/esm/index.mjs"),
    },
  },
  test: {
    dir: here(".."),
    include: ["behaviour.spec.ts", "middleware.spec.ts", "workerd/test/*.spec.ts"],
    globals: true,
  },
  plugins: [
    cloudflareTest({
      miniflare: {
        // Deliver queued messages promptly so the Queue test does not wait
        // for the production batch timeout.
        queueConsumers: {
          "expressots-micro-bindings-jobs": { maxBatchTimeout: 0.05 },
        },
      },
      wrangler: { configPath: "./wrangler.toml" },
    }),
  ],
});
