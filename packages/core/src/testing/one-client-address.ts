/**
 * One client address for the requests to a v4 test application.
 *
 * The base URL names `localhost`, which is `::1` and `127.0.0.1`, and the
 * server listens on both. `fetch()` opens more than one connection, and Node
 * chooses the address for each: it takes the other one when the first does not
 * answer within 250 ms, as on a busy machine. Whatever counts by `req.ip`, such
 * as a rate limit, would then see two clients.
 */

import type { IncomingMessage, Server } from "node:http";

const LOOPBACK = new Set(["::1", "127.0.0.1", "::ffff:127.0.0.1"]);

/** A test that writes an address in its URL chose it, so it keeps it. */
const NAMES_ADDRESS = /^(127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** The events of a server that carry a request. */
const WITH_REQUEST = new Set([
  "request",
  "upgrade",
  "checkContinue",
  "checkExpectation",
]);

/**
 * Give every loopback connection the address of the first one. The value is
 * one the application would have seen anyway, so a test that expects `::1` or
 * `::ffff:127.0.0.1` still finds it.
 *
 * It is done at the server, not in the client: so it covers every client that
 * uses the base URL, and leaves the URL, the `Host` header and a client's own
 * agent alone.
 */
export function useOneClientAddress(server: unknown): void {
  const { emit } = server as Server;
  if (typeof emit !== "function") return;

  let first: { address: string; family: string | undefined } | undefined;
  const unify = ({ socket, headers }: IncomingMessage): void => {
    const address = socket?.remoteAddress;
    if (!address || !LOOPBACK.has(address)) return;
    if (NAMES_ADDRESS.test(headers?.host ?? "")) return;

    first ??= { address, family: socket.remoteFamily };
    if (address === first.address) return;
    Object.defineProperties(socket, {
      remoteAddress: { value: first.address, configurable: true },
      remoteFamily: { value: first.family, configurable: true },
    });
  };

  // Not a listener: tests take the application from `listeners("request")[0]`,
  // and with a listener for "upgrade" Node no longer answers one by itself.
  (server as Server).emit = function (
    this: Server,
    event: string,
    ...args: Array<unknown>
  ): boolean {
    if (WITH_REQUEST.has(event)) unify(args[0] as IncomingMessage);
    return Reflect.apply(emit, this, [event, ...args]) as boolean;
  } as Server["emit"];
}
