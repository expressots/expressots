/** Lets only the requests that the access policy accepts reach a server. */

import type { IncomingMessage, RequestListener, Server } from "node:http";
import type { Duplex } from "node:stream";
import { type AccessPolicy, type Refusal, refusalOf } from "./access-policy.js";

/** How many refused names are logged. Each is logged once. */
const MAX_LOGGED_NAMES = 20;

type UpgradeListener = (
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
) => void;

/**
 * Put the access policy in front of everything that listens to `server` now:
 * each request and each upgrade reaches those listeners only when the policy
 * accepts it, and is answered with a 403 otherwise.
 *
 * Call it after Socket.IO is attached. Engine.IO asks its `allowRequest` for
 * a handshake only, and `io.engine.use()` does not see the other paths.
 */
export function guardServer(server: Server, policy: AccessPolicy): void {
  const logged = new Set<string>();

  const refusal = (request: IncomingMessage): Refusal | null => {
    let refused: Refusal | null;
    try {
      refused = refusalOf(request.headers, policy);
    } catch {
      return { name: "", text: "The request could not be checked." };
    }
    if (
      refused &&
      logged.size < MAX_LOGGED_NAMES &&
      !logged.has(refused.name)
    ) {
      logged.add(refused.name);
      try {
        console.warn(`[studio-agent] ${refused.text}`);
      } catch {
        // The answer says it too.
      }
    }
    return refused;
  };

  const onRequest = server.listeners("request") as Array<RequestListener>;
  server.removeAllListeners("request");
  server.on("request", (request, response) => {
    const refused = refusal(request);
    if (refused) {
      response.writeHead(403, answerHeaders(refused.text));
      response.end(`${refused.text}\n`);
      return;
    }
    for (const listener of onRequest) listener.call(server, request, response);
  });

  const onUpgrade = server.listeners("upgrade") as Array<UpgradeListener>;
  server.removeAllListeners("upgrade");
  server.on("upgrade", (request, socket, head) => {
    const refused = refusal(request);
    if (refused) {
      // Without a listener, a connection that breaks now would end the process.
      socket.on("error", () => socket.destroy());
      socket.once("finish", () => socket.destroy());
      const headers = Object.entries(answerHeaders(refused.text))
        .map(([name, value]) => `${name}: ${value}\r\n`)
        .join("");
      socket.end(`HTTP/1.1 403 Forbidden\r\n${headers}\r\n${refused.text}\n`);
      return;
    }
    for (const listener of onUpgrade) {
      listener.call(server, request, socket, head);
    }
  });
}

/** For a text of ASCII characters and the line end after it. */
function answerHeaders(text: string): Record<string, string> {
  return {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": String(text.length + 1),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    Connection: "close",
  };
}
