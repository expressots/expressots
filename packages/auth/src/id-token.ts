/** ID token checks: OpenID Connect Core 1.0, section 3.1.3.7. */

import { now } from "./cookies.js";
import { fromBase64Url, objectOf, sameText, utf8 } from "./encoding.js";

/** The clocks of two servers may differ by this many seconds. */
const CLOCK_SKEW = 60;

/**
 * The signatures accepted. An allow-list: `none`, and `HS256` signed with
 * the public key as its secret, are not on it.
 */
const ALGORITHMS = {
  RS256: {
    kty: "RSA",
    key: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    verify: { name: "RSASSA-PKCS1-v1_5" },
  },
  ES256: {
    kty: "EC",
    key: { name: "ECDSA", namedCurve: "P-256" },
    verify: { name: "ECDSA", hash: "SHA-256" },
  },
} as const;

/** A public key, as a provider publishes it (RFC 7517). */
export interface PublicKey extends JsonWebKey {
  readonly kid?: string;
}

/** What an ID token has to say. */
export interface Expected {
  readonly issuer: string;
  readonly clientId: string;
  readonly nonce: string;
}

/** Why a token was refused, in words that repeat nothing from it. */
export class TokenRefused extends Error {}

/** The one key that can have signed the token, or `undefined`. */
function keyFor(
  keys: ReadonlyArray<PublicKey>,
  kid: unknown,
  alg: keyof typeof ALGORITHMS,
): PublicKey | undefined {
  const usable = keys.filter(
    (key) =>
      key.kty === ALGORITHMS[alg].kty &&
      (key.use === undefined || key.use === "sig") &&
      (key.alg === undefined || key.alg === alg) &&
      (kid === undefined || key.kid === kid),
  );
  return usable.length === 1 ? usable[0] : undefined;
}

/**
 * Check an ID token and return its claims.
 *
 * @param keyIn - Runs `find` on the provider's keys and gives what it finds.
 *   When it finds none, the keys are fetched again: the provider may have
 *   rotated them.
 * @throws TokenRefused naming the check that failed.
 */
export async function verifyIdToken(
  token: string,
  expected: Expected,
  keyIn: (
    find: (keys: ReadonlyArray<PublicKey>) => PublicKey | undefined,
  ) => Promise<PublicKey | undefined>,
): Promise<Record<string, unknown>> {
  const [head = "", body = "", signed = "", ...rest] = token.split(".");
  const header = objectOf(head);
  const claims = objectOf(body);
  const signature = fromBase64Url(signed);
  if (!header || !claims || !signature || rest.length > 0)
    throw new TokenRefused("it is not a signed JWT");

  const alg = header.alg as keyof typeof ALGORITHMS;
  if (!Object.hasOwn(ALGORITHMS, String(alg)))
    throw new TokenRefused("its algorithm is not RS256 or ES256");
  if (header.crit !== undefined)
    throw new TokenRefused("it uses an extension this package does not know");

  const jwk = await keyIn((keys) => keyFor(keys, header.kid, alg));
  if (!jwk) throw new TokenRefused("the provider publishes no key for it");
  // 2048 bits are 342 base64url digits (RFC 7518, section 3.3).
  if (alg === "RS256" && (jwk.n?.length ?? 0) < 342)
    throw new TokenRefused("its key is shorter than 2048 bits");
  const { key: algorithm, verify } = ALGORITHMS[alg];
  // Only the public numbers: other members could make the import refuse the key.
  const { kty, n, e, crv, x, y } = jwk;
  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      kty === "RSA" ? { kty, n, e } : { kty, crv, x, y },
      algorithm,
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify(verify, key, signature, utf8(`${head}.${body}`));
  } catch {
    // A key that cannot be imported verifies nothing.
  }
  if (!valid) throw new TokenRefused("its signature is not valid");

  const { iss, aud, azp, exp, iat, nbf, nonce, sub } = claims;
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (iss !== expected.issuer) throw new TokenRefused("its issuer is not the provider's");
  if (
    !audiences.includes(expected.clientId) ||
    (audiences.length > 1 && azp === undefined) ||
    (azp !== undefined && azp !== expected.clientId)
  )
    throw new TokenRefused("it was issued to another application");
  if (typeof exp !== "number" || exp <= now() - CLOCK_SKEW)
    throw new TokenRefused("it has expired");
  if (
    typeof iat !== "number" ||
    iat > now() + CLOCK_SKEW ||
    (nbf !== undefined && !((nbf as number) <= now() + CLOCK_SKEW))
  )
    throw new TokenRefused("it was issued in the future: check this server's clock");
  if (typeof nonce !== "string" || !sameText(nonce, expected.nonce))
    throw new TokenRefused("its nonce is not the one this sign-in sent");
  if (typeof sub !== "string" || sub === "") throw new TokenRefused("it names no user");
  return claims;
}
