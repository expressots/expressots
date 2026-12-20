import { randomBytes, createHash } from "crypto";

/**
 * Generate a cryptographically random URL-safe string (RFC 4648 base64url).
 */
export function randomUrlSafe(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

/**
 * Derive the PKCE S256 challenge for a verifier (RFC 7636).
 */
export function pkceChallengeS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}
