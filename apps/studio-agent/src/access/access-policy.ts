/**
 * Access control for the agent's Socket.IO server.
 *
 * The agent serves recorded requests, logs, the DI graph and an HTTP
 * dispatcher, so who may connect matters. Four rules apply:
 *
 *   1. Bind address. The server listens on loopback unless a host is
 *      configured, so other machines cannot reach it.
 *   2. Name. Without a token, a request is answered only when its `Host` is
 *      a loopback name or address, the configured host, or the name of an
 *      allowed origin. With a token the name is free: the token decides.
 *   3. Origin. A request that names its origin is answered only for a
 *      loopback origin or one that was explicitly allowed. One without an
 *      origin is left to the name and the token.
 *   4. Token. Optional on loopback, mandatory otherwise. When the agent
 *      is bound to a non-loopback interface and no token was configured,
 *      one is generated so the socket is never open to the network.
 *
 * `request-gate.ts` applies 2 and 3 to every request and upgrade. The token
 * is asked for when a Socket.IO client joins: before that, the server tells
 * only that it runs (`/health`) and the parameters of the connection.
 *
 * Everything here is pure so it can be tested without a server.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Interface the agent binds to when nothing else is configured. */
export const DEFAULT_AGENT_HOST = "127.0.0.1";

export const ENV_HOST = "EXPRESSOTS_STUDIO_HOST";
export const ENV_TOKEN = "EXPRESSOTS_STUDIO_TOKEN";
export const ENV_ALLOWED_ORIGINS = "EXPRESSOTS_STUDIO_ALLOWED_ORIGINS";

/** Resolved access rules for one agent instance. */
export interface AccessPolicy {
  /** Interface the server binds to. */
  host: string;
  /** Shared secret a client must present, or `null` when none is required. */
  token: string | null;
  /** True when `token` was generated because none was configured. */
  tokenGenerated: boolean;
  /** Extra browser origins allowed besides loopback ones, normalised. */
  allowedOrigins: string[];
}

/** What a caller may configure; every field falls back to the environment. */
export interface AccessPolicyInput {
  host?: string;
  authToken?: string;
  allowedOrigins?: string[];
}

/**
 * Whether a hostname or address refers to this machine only.
 *
 * Accepts `localhost`, any `127.0.0.0/8` address, and `::1` with or
 * without brackets.
 */
export function isLoopbackHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  if (value === "localhost" || value === "::1" || value === "[::1]") {
    return true;
  }
  return /^127(?:\.\d{1,3}){3}$/.test(value);
}

/** `scheme://host[:port]` for a URL-ish string, or `null` if unparseable. */
function normaliseOrigin(origin: string): string | null {
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Build the access policy from explicit options, then the environment,
 * then safe defaults.
 */
export function resolveAccessPolicy(
  input: AccessPolicyInput = {},
  env: NodeJS.ProcessEnv = process.env,
): AccessPolicy {
  const host =
    nonEmpty(input.host) ?? nonEmpty(env[ENV_HOST]) ?? DEFAULT_AGENT_HOST;

  const rawOrigins =
    input.allowedOrigins ?? (env[ENV_ALLOWED_ORIGINS] ?? "").split(",");
  const allowedOrigins = rawOrigins
    .map((origin) => normaliseOrigin(origin.trim()))
    .filter((origin): origin is string => origin !== null);

  let token = nonEmpty(input.authToken) ?? nonEmpty(env[ENV_TOKEN]) ?? null;
  let tokenGenerated = false;
  if (token === null && !isLoopbackHost(host)) {
    token = randomBytes(24).toString("base64url");
    tokenGenerated = true;
  }

  return { host, token, tokenGenerated, allowedOrigins };
}

/** Whether a browser `Origin` header value may talk to the agent. */
export function isOriginAllowed(origin: string, policy: AccessPolicy): boolean {
  const normalised = normaliseOrigin(origin);
  // Covers the literal "null" origin (sandboxed frames, file:// pages).
  if (normalised === null) return false;
  if (isLoopbackHost(new URL(normalised).hostname)) return true;
  return policy.allowedOrigins.includes(normalised);
}

type HeaderValue = string | string[] | undefined;

function firstHeader(value: HeaderValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The hostname in a `Host` header as a URL has it: lower case, an IPv6
 * address in brackets, without the port and a dot at the end. `null` when
 * the header is missing or is no host.
 */
export function hostnameOf(header: string | undefined): string | null {
  // More than a host, such as `user@host` or `host/path`, is no host.
  if (!header || !/^(?:\[[^\]]+\]|[^\s:/?#@%\\[\]]+)(?::\d*)?$/.test(header)) {
    return null;
  }
  try {
    return withoutLastDot(new URL(`http://${header}`).hostname) || null;
  } catch {
    return null;
  }
}

function withoutLastDot(hostname: string): string {
  return hostname.replace(/\.$/, "");
}

/** Whether the agent answers to this hostname when no token is set. */
function isNameAccepted(hostname: string, policy: AccessPolicy): boolean {
  return (
    isLoopbackHost(hostname) ||
    hostname === policy.host.toLowerCase() ||
    policy.allowedOrigins.some(
      (origin) => withoutLastDot(new URL(origin).hostname) === hostname,
    )
  );
}

/** Why a request is not answered. */
export interface Refusal {
  /** The name or origin that was not accepted. Printable ASCII, cut. */
  name: string;
  /** One line that also says what allows it. Printable ASCII. */
  text: string;
}

/** A value from outside, so that a log can show it: one short word. */
function shown(value: string): string {
  const word = value.slice(0, 100).replace(/[^\x21-\x7e]/g, "?");
  return value.length > 100 ? `${word}...` : word;
}

/**
 * Decide about one request by its headers, whatever it asks for: `null` when
 * it may be answered.
 *
 * A proxy's `X-Forwarded-Host` and `Forwarded` are not read, since any client
 * can send them. A request without an `Origin` comes from a program or from
 * the page's own origin. A browser may also leave it out for a page of
 * another site, and then says so in `Sec-Fetch-Site`.
 */
export function refusalOf(
  headers: Record<string, HeaderValue>,
  policy: AccessPolicy,
): Refusal | null {
  if (policy.token === null) {
    const host = firstHeader(headers["host"]);
    if (!host) {
      return {
        name: "",
        text: "The Host header is missing. Call the Studio agent by a name, such as localhost.",
      };
    }
    const hostname = hostnameOf(host);
    if (hostname === null || !isNameAccepted(hostname, policy)) {
      const name = shown(hostname ?? host);
      return {
        name,
        text: `The Studio agent does not answer to the name "${name}". If you call it by this name, add http:// and the name to ${ENV_ALLOWED_ORIGINS}.`,
      };
    }
  }

  const origin = firstHeader(headers["origin"]);
  if (origin) {
    if (isOriginAllowed(origin, policy)) return null;
    const name = shown(origin);
    return {
      name,
      text: `The Studio agent does not answer a page from "${name}". If you open Studio at this address, add it to ${ENV_ALLOWED_ORIGINS}.`,
    };
  }
  if (firstHeader(headers["sec-fetch-site"])?.toLowerCase() === "cross-site") {
    return {
      name: "cross-site",
      text: `The Studio agent does not answer a page of another site. If you open Studio there, add its address to ${ENV_ALLOWED_ORIGINS}.`,
    };
  }
  return null;
}

/**
 * Token a client presented in its Socket.IO handshake: `auth.token`
 * (the client's `auth` option) or a `token` query parameter (so a URL
 * such as `ws://host:3334?token=…` works where only a URL can be set).
 */
export function extractHandshakeToken(handshake: {
  auth?: unknown;
  query?: unknown;
}): string | undefined {
  const auth = handshake.auth as { token?: unknown } | undefined;
  if (typeof auth?.token === "string") return auth.token;

  const query = handshake.query as { token?: unknown } | undefined;
  const fromQuery = Array.isArray(query?.token) ? query.token[0] : query?.token;
  return typeof fromQuery === "string" ? fromQuery : undefined;
}

/** Whether the presented token satisfies the policy. Constant-time. */
export function isTokenAccepted(
  presented: string | undefined,
  policy: AccessPolicy,
): boolean {
  if (policy.token === null) return true;
  if (typeof presented !== "string") return false;
  const digest = (value: string): Buffer =>
    createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(presented), digest(policy.token));
}
