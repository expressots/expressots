import { readFileSync } from "node:fs";
import { join } from "node:path";

// RFC #947 keeps cloudflareAdapter until the new path "passes the same
// suite". test/workerd runs a copy of the adapter's bindings acceptance suite
// against a Worker built on this package; this keeps the copy the same suite.
describe("the Cloudflare bindings acceptance suite", () => {
  it("is the adapter's suite, unchanged", () => {
    const adapterSuite = readFileSync(
      join(
        __dirname,
        "../../adapter-express/test/cloudflare-bindings-worker/test/bindings.spec.ts",
      ),
      "utf8",
    );
    const microSuite = readFileSync(join(__dirname, "workerd/test/bindings.spec.ts"), "utf8");
    expect(microSuite).toBe(adapterSuite);
  });
});
