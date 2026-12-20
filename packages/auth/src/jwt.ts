import { createHmac, timingSafeEqual } from "crypto";

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/**
 * Decode the payload of a compact JWT without verifying the signature.
 * Used for OIDC id tokens received over a trusted TLS channel in the
 * same response as the token exchange.
 */
export function decodeJwtPayload<
  T extends Record<string, unknown> = Record<string, unknown>,
>(token: string): T {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid JWT: expected 3 segments");
  }
  return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as T;
}

export interface SessionTokenOptions {
  /** HMAC secret. Must be at least 32 characters. */
  secret: string;
  /** Lifetime in seconds. Defaults to 1 hour. */
  expiresIn?: number;
  /** Issuer claim written to the token and required at verification. */
  issuer?: string;
}

/**
 * Sign a small HS256 session token carrying the user profile. This is a
 * minimal JWT implementation scoped to exactly what the session cookie
 * flow needs; no external dependency required.
 */
export function signSessionToken(
  payload: Record<string, unknown>,
  options: SessionTokenOptions,
): string {
  if (!options.secret || options.secret.length < 32) {
    throw new Error("Session secret must be at least 32 characters");
  }
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    ...payload,
    iat: now,
    exp: now + (options.expiresIn ?? 3600),
    ...(options.issuer ? { iss: options.issuer } : {}),
  };
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(JSON.stringify(claims));
  const signature = createHmac("sha256", options.secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

/**
 * Verify an HS256 session token and return its claims, or null when the
 * token is malformed, expired, has a bad signature or wrong issuer.
 */
export function verifySessionToken<
  T extends Record<string, unknown> = Record<string, unknown>,
>(token: string, options: Omit<SessionTokenOptions, "expiresIn">): T | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const expected = createHmac("sha256", options.secret)
    .update(`${parts[0]}.${parts[1]}`)
    .digest("base64url");
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }
  let claims: T;
  try {
    claims = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as T;
  } catch {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp === "number" && claims.exp < now) {
    return null;
  }
  if (options.issuer && claims.iss !== options.issuer) {
    return null;
  }
  return claims;
}
