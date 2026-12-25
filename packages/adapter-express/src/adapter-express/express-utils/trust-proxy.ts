// What `setTrustProxy()` does: refuse a setting that would let a caller choose
// its address, and read `req.ip` by the rules of the v5 option of the same
// name (`@expressots/micro`, `src/node/client-address.ts`). Express alone
// differs from them where an entry has a port or is no address, and where the
// header has fewer entries than there are proxies.

import { FrameworkError } from "@expressots/core";
import express from "express";
import type { IncomingMessage } from "node:http";
import { BlockList, isIP, SocketAddress } from "node:net";

/** The proxies in front of the application, as `serve()` of v5 takes them. */
export type TrustProxy = false | number | ReadonlyArray<string>;

/** Express's `trust proxy fn`: whether the address so many hops away is a proxy's. */
type Trusts = (address: string | undefined, hop: number) => boolean;

/** Whether strangers are in the range, so that they would choose their own address. */
function isTooWide(address: string, family: number, length: number): boolean {
  // The widest private ranges are 10.0.0.0/8 and fc00::/7.
  if (family === 4) return length < 8;
  if (length < 7) return true;
  // 10.0.0.0/8 written as IPv6 is a /104. A wider range must not meet the IPv4 block.
  if (length >= 104) return false;
  const range = new BlockList();
  range.addSubnet(address, Math.min(length, 96), "ipv6");
  return range.check("::ffff:0.0.0.0", "ipv6");
}

/**
 * Refuse a value that would trust everyone, or is not a setting.
 *
 * @param owner - The class whose `setTrustProxy()` was called, for the error.
 * @throws FrameworkError EXP4006
 */
export function checkTrustProxy(owner: string, value: unknown): asserts value is TrustProxy {
  const refuse = (what: unknown, why: string, fix: string): Error =>
    new FrameworkError(
      // JSON has no NaN, which a missing environment variable gives.
      `setTrustProxy() cannot use ${typeof what === "number" ? what : JSON.stringify(what)}.`,
      "EXP4006",
      { requestedBy: `${owner}.setTrustProxy()`, why, fix },
    );
  if (value === false) return;
  if (!Array.isArray(value)) {
    if (Number.isSafeInteger(value) && (value as number) >= 0) return;
    throw refuse(
      value,
      value === true
        ? "with every proxy trusted, a client chooses its own address by sending X-Forwarded-For."
        : "it is not a whole number of proxies, not a list of their addresses, and not false.",
      'Give the number of proxies in front of the application, e.g. 1, or their addresses, e.g. ["10.0.0.0/8"].',
    );
  }
  // Not forEach(): it would skip a hole.
  for (const item of value) {
    const [, address, length] = /^([^/%]+)(?:\/(\d{1,3}))?$/.exec(String(item)) ?? [];
    const family = address ? isIP(address) : 0;
    const width = family === 4 ? 32 : 128;
    if (typeof item !== "string" || !family || Number(length ?? 0) > width) {
      throw refuse(
        item,
        "it is no IP address or range, so no proxy could match it.",
        'Write an address or a range, e.g. "10.0.0.7" or "10.0.0.0/8".',
      );
    }
    if (isTooWide(address, family, Number(length ?? width))) {
      throw refuse(
        item,
        "a client in a trusted range chooses its own address.",
        "Name your proxies' own addresses or their network, no wider than 10.0.0.0/8 or fc00::/7.",
      );
    }
  }
}

/** An IPv4 client of an IPv6 socket is `::ffff:1.2.3.4`: give `1.2.3.4`, however it is written. */
function plain(address: string): string {
  if (!/^[0:]+ffff:/i.test(address)) return address;
  const short = new SocketAddress({ address, family: "ipv6" }).address;
  return /^::ffff:[\d.]+$/.test(short) ? short.slice(7) : address;
}

/** What proxies write for a client: an address, some with its port, IPv6 then in brackets. */
const ENTRY = /^(?:([\d.]+)(?::\d+)?|\[([\da-f:.]+)\](?::\d+)?|([\da-f:.]+))$/i;

/** The address in one entry of the header, or `undefined` for anything else (`unknown`, garbage). */
function addressIn(entry: string): string | undefined {
  // The longest IPv6 address with brackets and a port has 53 characters.
  const match = entry.length > 53 ? null : ENTRY.exec(entry);
  const address = match?.[1] ?? match?.[2] ?? match?.[3];
  return address && isIP(address) ? plain(address) : undefined;
}

/**
 * From the socket's address to the client's: each is the word of the one
 * before it, which is a trusted proxy. It ends at the first that is not one,
 * and at an entry that is no address: nobody vouches for what is further left.
 */
function forwarded(
  req: IncomingMessage,
  trusts: Trusts,
  proxies: number,
): Array<string | undefined> {
  const socket = req.socket.remoteAddress;
  const addresses = [socket === undefined ? undefined : plain(socket)];
  // Node joins a header sent several times, in order.
  const header = (req.headers["x-forwarded-for"] ?? "") as string;
  let end = header.length;
  while (end > 0 && trusts(addresses[addresses.length - 1], addresses.length - 1)) {
    const comma = header.lastIndexOf(",", end - 1);
    const next = addressIn(header.slice(comma + 1, end).trim());
    if (next === undefined) break;
    addresses.push(next);
    end = comma;
  }
  // Fewer entries than proxies: the request did not come through them all, so
  // its sender may have written every entry.
  return addresses.length <= proxies ? addresses.slice(0, 1) : addresses;
}

/**
 * Set Express's `trust proxy`, for `req.protocol` and `req.hostname`, and make
 * `req.ip` and `req.ips` of the application follow v5's rules.
 */
export function applyTrustProxy(app: express.Application, value: TrustProxy): void {
  app.set("trust proxy", value);
  const trusts = app.get("trust proxy fn") as Trusts;
  const proxies = typeof value === "number" ? value : 0;
  // What every request of this application inherits from; Express's types leave it out.
  const { request } = app as unknown as { request: express.Request };
  const define = (
    name: "ip" | "ips",
    read: (addresses: Array<string | undefined>) => unknown,
  ): object =>
    Object.defineProperty(request, name, {
      configurable: true,
      enumerable: true,
      get(this: express.Request): unknown {
        // A mounted Express application may have a setting of its own.
        return this.app.get("trust proxy fn") === trusts
          ? read(forwarded(this, trusts, proxies))
          : Reflect.get(express.request, name, this);
      },
    });
  define("ip", (addresses) => addresses[addresses.length - 1]);
  define("ips", (addresses) => addresses.slice(1).reverse());
}
