/**
 * Who sent a request: the address at the other end of the socket or, behind
 * proxies the application names, the one those proxies vouch for in
 * `X-Forwarded-For`.
 *
 * Each proxy appends the address it was called from, so the header is
 * trustworthy from its right end only, and only as far as the proxies are
 * ours: everything to the left is what the client chose to send.
 */

import { log } from "../log.js";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { optionError } from "../middleware/option-error.js";

/**
 * The proxies in front of the application: how many there are, or their
 * addresses and ranges. See {@link NodeHandlerOptions.trustProxy}.
 * @public API
 */
export type TrustProxy = false | number | ReadonlyArray<string>;

/** Reads a request's client address. Built once, with the settings; nothing is made per request. */
export type AddressReader = (req: IncomingMessage) => string | undefined;

/** The first 24 hex digits of an IPv4 address written as IPv6 (`::ffff:a.b.c.d`). */
const MAPPED = "0".repeat(20) + "ffff";

/** An IPv4 address as a number. */
export function ipv4Number(address: string): number {
  let number = 0;
  for (const part of address.split(".")) number = number * 256 + Number(part);
  return number;
}

/**
 * A valid address as 32 hex digits, an IPv4 one in its IPv4-mapped form.
 * Without the zone of a link-local one (`fe80::1%eth0`), which names an
 * interface of this machine.
 */
export function hexOf(address: string): string {
  if (!address.includes(":")) {
    return MAPPED + ipv4Number(address).toString(16).padStart(8, "0");
  }
  const zone = address.indexOf("%");
  if (zone > 0) address = address.slice(0, zone);
  let hex = "";
  let gap = -1; // where "::" stands for zeros
  for (const group of address.split(":")) {
    if (group === "") gap = gap < 0 ? hex.length : gap;
    else if (group.includes(".")) hex += ipv4Number(group).toString(16).padStart(8, "0");
    else hex += group.padStart(4, "0");
  }
  if (gap >= 0) hex = hex.slice(0, gap) + "0".repeat(32 - hex.length) + hex.slice(gap);
  return hex.toLowerCase();
}

/** An IPv4 client of an IPv6 socket is `::ffff:1.2.3.4`: give `1.2.3.4`, however it is written. */
function plain(address: string): string {
  if (/^::ffff:[\d.]+\.\d+$/.test(address)) return address.slice(7);
  if (!/^[0:]+ffff:/i.test(address)) return address;
  const hex = hexOf(address);
  return hex.startsWith(MAPPED)
    ? [24, 26, 28, 30].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(".")
    : address;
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

/** Whether an address, as {@link hexOf} writes it, is in a range. */
type Range = (hex: string) => boolean;

/** Read one trusted address or CIDR range. A range so wide that strangers are in it is refused. */
function rangeOf(owner: string, item: unknown, index: number): Range {
  const refuse = (fix: string, why?: string): Error =>
    optionError(owner, "trustProxy", item, fix, why, index);
  const [, address, length] = /^([^/%]+)(?:\/(\d{1,3}))?$/.exec(String(item)) ?? [];
  const family = address ? isIP(address) : 0;
  const width = family === 4 ? 32 : 128;
  if (typeof item !== "string" || !family || Number(length ?? 0) > width) {
    throw refuse(
      String(item).includes("%")
        ? 'Leave out the zone, "%" and what follows: an address is trusted on every interface.'
        : 'Write an address or a range, e.g. "10.0.0.7" or "10.0.0.0/8".',
    );
  }
  const value = (hex: string): bigint => BigInt(`0x${hex}`);
  const base = value(hexOf(address));
  const bits = length === undefined ? 128 : Number(length) + 128 - width;
  const range =
    (size: number): Range =>
    (hex) =>
      (value(hex) ^ base) >> BigInt(128 - size) === 0n;
  // The widest private ranges are 10.0.0.0/8 and fc00::/7. In 128 bits the
  // first is a /104, and any wider range that meets the IPv4 block is refused.
  if (bits < 7 || (bits < 104 && range(Math.min(bits, 96))(hexOf("0.0.0.0")))) {
    throw refuse(
      "Name your proxies' own addresses or their network, no wider than 10.0.0.0/8 or fc00::/7.",
      "a client in a trusted range chooses its own address.",
    );
  }
  return range(bits);
}

/**
 * Build the function that reads a request's client address.
 *
 * @param owner - The function whose option this is, for its error.
 * @param environment - The application's, for what it logs.
 * @throws FrameworkError EXP4006 for a setting that would trust everyone, or is not one.
 */
export function addressReader(
  trustProxy: TrustProxy | undefined,
  owner = "serve",
  environment?: string,
): AddressReader {
  if (trustProxy === undefined) return warnOnce(socketAddress, environment);
  if (trustProxy === false) return socketAddress;
  if (Array.isArray(trustProxy)) {
    const ranges = trustProxy.map((item, index) => rangeOf(owner, item, index));
    return (req) =>
      forwarded(req, (address) => {
        if (address === undefined) return false;
        const hex = hexOf(address);
        return ranges.some((range) => range(hex));
      });
  }
  if (!Number.isSafeInteger(trustProxy) || (trustProxy as number) < 0) {
    throw optionError(
      owner,
      "trustProxy",
      trustProxy,
      'Give the number of proxies in front of the application, e.g. 1, or their addresses, e.g. ["10.0.0.0/8"].',
      (trustProxy as unknown) === true
        ? "with every proxy trusted, a client chooses its own address by sending X-Forwarded-For."
        : undefined,
    );
  }
  const proxies = trustProxy as number;
  return (req) => {
    const direct = socketAddress(req);
    let hops = 0;
    const address = forwarded(req, () => hops++ < proxies);
    // Fewer entries than proxies, or one that is no address: the request did
    // not come through them all, so its sender may have written every entry.
    return hops <= proxies ? direct : address;
  };
}

/**
 * The address at the other end of the socket: `undefined` on a Unix socket, or
 * once it has closed. A link-local one keeps its zone, as Node gives it: the
 * same address on another interface is another machine.
 */
function socketAddress(req: IncomingMessage): string | undefined {
  const address = req.socket.remoteAddress;
  return address === undefined ? undefined : plain(address);
}

/**
 * Walk from the socket to the left through the header while `trusted` says
 * the address is a proxy's. Stops at the first that is not. An entry that is
 * no address stops it too, at the proxy that wrote it: what is further left
 * nobody vouches for.
 */
function forwarded(
  req: IncomingMessage,
  trusted: (address: string | undefined) => boolean,
): string | undefined {
  // Node joins a header sent several times, in order.
  const header = (req.headers["x-forwarded-for"] ?? "") as string;
  let address = socketAddress(req);
  let end = header.length;
  while (trusted(address) && end > 0) {
    const comma = header.lastIndexOf(",", end - 1);
    const next = addressIn(header.slice(comma + 1, end).trim());
    if (next === undefined) break;
    address = next;
    end = comma;
  }
  return address;
}

/**
 * Say once that a proxy seems to be in front and is not named, since every
 * client then has the proxy's address. A client can send the header too,
 * which costs one line in the log.
 */
function warnOnce(read: AddressReader, environment: string | undefined): AddressReader {
  let warned = false;
  return (req) => {
    if (!warned && req.headers["x-forwarded-for"] !== undefined) {
      warned = true;
      log(
        environment,
        "warn",
        "A request has X-Forwarded-For, which is ignored: every client behind a proxy has the proxy's address.\n" +
          "  Fix: serve(app, { trustProxy: 1 }), the number of proxies in front of the application, or trustProxy: false if there is none.",
      );
    }
    return read(req);
  };
}
