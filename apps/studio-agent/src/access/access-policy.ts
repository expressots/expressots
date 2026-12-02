/**
 * Access control for the agent's Socket.IO server.
 *
 * The agent serves recorded requests, logs, the DI graph and an HTTP
 * dispatcher, so who may connect matters. Three independent gates apply:
 *
 *   1. Bind address. The server listens on loopback unless a host is
 *      configured, so other machines cannot reach it.
 *   2. Origin. A browser page may connect only from a loopback origin or
 *      one that was explicitly allowed. This stops a web page the
 *      developer happens to have open from reading the agent.
 *   3. Token. Optional on loopback, mandatory otherwise. When the agent
 *      is bound to a non-loopback interface and no token was configured,
 *      one is generated so the socket is never open to the network.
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
 * Transport-level gate, applied to every Engine.IO handshake and upgrade.
 *
 * A request carrying an `Origin` is decided by that origin. One without
 * comes from a non-browser client (the Studio CLI, a script) and is let
 * through to the token gate, unless the browser marked it cross-site:
 * `no-cors` requests omit `Origin` but still carry `Sec-Fetch-Site`.
 */
export function isRequestAllowed(
  headers: Record<string, HeaderValue>,
  policy: AccessPolicy,
): boolean {
  const origin = firstHeader(headers["origin"]);
  if (origin !== undefined && origin !== "") {
    return isOriginAllowed(origin, policy);
  }
  return firstHeader(headers["sec-fetch-site"])?.toLowerCase() !== "cross-site";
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
