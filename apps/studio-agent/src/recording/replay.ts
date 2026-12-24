/** Send a recorded request to the application again. */

import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { isRedacted, withoutRedactedParams } from "../access/redaction.js";
import type { RecordedRequest } from "../types/index.js";
import { resendOf } from "./resend.js";

export interface ReplayAnswer {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  text: string;
}

/**
 * Send a recorded request again, once: a redirect is an answer like any
 * other, and is not followed.
 *
 * It goes to `appPort` on this machine, and nowhere else, with the recorded
 * `Host`, so that an application that tells its hosts apart answers for the
 * same one. While the port is not known, nothing is sent.
 *
 * `node:http` and not `fetch`, which sends a `Host` of its own and refuses a
 * body with `GET` and `HEAD`.
 *
 * @param learnsPort - Whether the next request to the application tells the
 *   agent its port.
 * @throws With the reason, when it cannot be sent.
 */
export async function replay(
  recorded: RecordedRequest,
  appPort: number | undefined,
  signal: AbortSignal,
  learnsPort = false,
): Promise<ReplayAnswer> {
  const { headers: resent, body, refused } = resendOf(recorded);
  if (refused) throw new Error(refused);
  if (!appPort) {
    throw new Error(
      "The port of the application is not known, so nothing was sent: give the Studio agent the port as its `appPort` option, or set the PORT variable." +
        (learnsPort
          ? " One request to the application is enough too: the agent learns the port from it."
          : ""),
    );
  }

  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(resent)) {
    // The placeholder of a credential would only be refused as a wrong one.
    if (!isRedacted(value)) headers[name] = value;
  }
  const host = Object.entries(recorded.headers ?? {}).find(
    ([name]) => name.toLowerCase() === "host",
  )?.[1];
  if (host) headers.host = host;
  const bytes = body === undefined ? undefined : Buffer.from(body);
  if (bytes) headers["content-length"] = String(bytes.length);

  const target = new URL(`http://localhost:${appPort}`);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      target,
      {
        method: recorded.method,
        path: pathOf(recorded),
        headers,
        agent: false,
        signal,
      },
      (response) => {
        const chunks: Array<Buffer> = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            statusText: response.statusMessage ?? "",
            headers: joined(response.headers),
            text: unpacked(
              Buffer.concat(chunks),
              response.headers["content-encoding"],
            ),
          }),
        );
      },
    );
    request.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ECONNREFUSED" || error.code === "ENOTFOUND"
          ? new Error(
              `The application does not answer at ${target.host} (${error.code}).`,
            )
          : error,
      ),
    );
    request.end(bytes);
  });
}

/** Path and query, also of a request that named a whole address. */
function pathOf(recorded: RecordedRequest): string {
  const url = withoutRedactedParams(recorded.url || recorded.path || "/");
  if (/^https?:\/\//i.test(url)) {
    const { pathname, search } = new URL(url);
    return pathname + search;
  }
  return url.startsWith("/") ? url : `/${url}`;
}

function joined(headers: IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    out[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}

const UNPACK: Record<string, (body: Buffer) => Buffer> = {
  gzip: gunzipSync,
  deflate: inflateSync,
  br: brotliDecompressSync,
};

function unpacked(body: Buffer, encoding: string | undefined): string {
  const unpack = UNPACK[encoding?.trim().toLowerCase() ?? ""];
  if (!unpack || body.length === 0) return body.toString();
  try {
    return unpack(body).toString();
  } catch {
    return body.toString();
  }
}
