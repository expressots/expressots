import { join } from "node:path";
import { execFileSync } from "../../../../scripts/test-support/child-process";

/** Run a CommonJS script in the package's folder to its end, and give what it printed. */
export const runApart = (script: string): string =>
  execFileSync(process.execPath, ["-e", script], {
    cwd: join(__dirname, "../.."),
    encoding: "utf8",
    stdio: "pipe",
  });
