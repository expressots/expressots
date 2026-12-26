/**
 * An npm registry on localhost with the tarballs of this build, and nothing
 * else. A project that asks it for `@expressots/*` installs them by version
 * and by alias, as from npm, with no `file:` address in its package.json.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

/** Older than any minimum age a package manager asks for. */
const PUBLISHED = "2020-01-01T00:00:00.000Z";

/** Serves the .tgz files of a folder. Returns its address and `close()`. */
export async function serveTarballs(dir) {
  const packages = new Map();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".tgz"))) {
    const at = path.join(dir, file);
    const manifest = JSON.parse(
      execFileSync("tar", ["-xOzf", at, "package/package.json"], {
        encoding: "utf8",
      }),
    );
    packages.set(manifest.name, { file, manifest, bytes: fs.readFileSync(at) });
  }

  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const name = decodeURIComponent(pathname.slice(1));
    const tarball = [...packages.values()].find(
      ({ file }) => pathname === `/-/${file}`,
    );
    if (tarball) return response.end(tarball.bytes);
    const found = packages.get(name);
    if (!found) return response.writeHead(404).end("{}");
    const { file, manifest, bytes } = found;
    const { name: id, version } = manifest;
    const hash = (algorithm, encoding) =>
      createHash(algorithm).update(bytes).digest(encoding);
    const dist = {
      tarball: `${url}/-/${file}`,
      shasum: hash("sha1", "hex"),
      integrity: `sha512-${hash("sha512", "base64")}`,
    };
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        _id: id,
        name: id,
        "dist-tags": { latest: version },
        versions: { [version]: { ...manifest, _id: `${id}@${version}`, dist } },
        time: {
          created: PUBLISHED,
          modified: PUBLISHED,
          [version]: PUBLISHED,
        },
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, close: () => server.close() };
}
