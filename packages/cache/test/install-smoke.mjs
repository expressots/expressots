// Run with npm run test:install after building the package.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "expressots-cache-"));
const npm = process.env.npm_execpath;
function install(...packages) {
  execFileSync(
    process.execPath,
    [
      npm,
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...packages,
    ],
    { cwd: directory, stdio: "inherit" },
  );
}

try {
  const [pack] = JSON.parse(
    execFileSync(
      process.execPath,
      [npm, "pack", "--json", "--pack-destination", directory],
      { encoding: "utf8" },
    ),
  );
  writeFileSync(join(directory, "package.json"), '{"private":true}');
  copyFileSync(
    new URL("./installed.mjs", import.meta.url),
    join(directory, "installed.mjs"),
  );
  install("./" + pack.filename, "@expressots/core@5.0.0");
  const verify = (driver) =>
    execFileSync(process.execPath, ["installed.mjs", driver], {
      cwd: directory,
      stdio: "inherit",
    });
  verify("memory");
  if (process.env.CACHE_TEST_REDIS_URL) {
    install("ioredis@6.2.0");
    verify("redis");
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
