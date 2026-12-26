/**
 * Talks to one provider: its discovery document, keys, token endpoint and
 * API. Every failure is a 502 (EXP2008) in this package's own words: what a
 * provider sent is never repeated, since it can hold a token.
 */

import { AppError } from "@expressots/core/next";
import { TokenRefused, verifyIdToken, type PublicKey } from "./id-token.js";
import type { Endpoints, Provider, ProviderUser } from "./providers.js";

const TIMEOUT = 10_000;
/** Real answers are a few KiB. */
const MAX_ANSWER = 1024 * 1024;
/** Keys and discovery are fetched again after this long, so a withdrawn key stops working. */
const CACHE_FOR = 10 * 60_000;
/** While discovery fails, it is not asked again for this long: anyone can start a sign-in. */
const FAILED_FOR = 5_000;
/**
 * For a key the kept set lacks, the set is fetched again this long after the
 * last fetch began, not sooner. The token waits and is not refused: the
 * provider may have published its key just now.
 */
const KEYS_APART = 1_000;

/** What to do about the token errors RFC 6749 and GitHub define. The code picks the words; it is not sent. */
const TOKEN_ERRORS: Readonly<Record<string, string>> = {
  invalid_client: "Check the client id and the client secret.",
  incorrect_client_credentials: "Check the client id and the client secret.",
  unauthorized_client: "Allow the authorization code grant for the client.",
  redirect_uri_mismatch: "Register this application's callback URL with the provider.",
  invalid_grant: "The code was used or expired, or the callback URL differs. Sign in again.",
  bad_verification_code: "The code was used or expired. Sign in again.",
};

type Json = Record<string, unknown>;

/** https anywhere, http only on this machine. */
export function isSafeUrl(text: unknown): text is string {
  if (typeof text !== "string" || !URL.canParse(text)) return false;
  const { protocol, hostname } = new URL(text);
  return (
    protocol === "https:" ||
    (protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname))
  );
}

/**
 * What a log may say about a network error: its name and code. Its message
 * can quote a header, and so a token.
 */
function describeCause(error: unknown): string {
  const { name, code, cause } = error as {
    name?: string;
    code?: unknown;
    cause?: { code?: unknown };
  };
  const known = [code, cause?.code].find((value) => typeof value === "string");
  return [name, known].filter(Boolean).join(" ");
}

/** A body as text, or `undefined` past {@link MAX_ANSWER}. The declared length is not trusted. */
async function readAtMost(response: Response): Promise<string | undefined> {
  if (!response.body) return "";
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_ANSWER) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    // The parser's own message quotes the text it read, so it is dropped.
    return undefined;
  }
};

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;

/**
 * `work`, run once for all who ask while it is under way. On Workers each
 * request runs its own: a fetch ends with the request that began it, and
 * whoever else waits for it then waits for ever.
 */
function shared<A extends Array<unknown>, T>(
  work: (...args: A) => Promise<T>,
): (...args: A) => Promise<T> {
  // Not navigator.userAgent, which a compatibility flag removes.
  if ("WebSocketPair" in globalThis || "EdgeRuntime" in globalThis) return work;
  let underWay: Promise<T> | undefined;
  return (...args) =>
    (underWay ??= work(...args).finally(() => {
      underWay = undefined;
    }));
}

/** The provider's key set, and which fetch of it this was: the first is 1. */
interface KeySet {
  readonly list: ReadonlyArray<PublicKey>;
  readonly at: number;
  readonly nth: number;
}

export class ProviderClient {
  private found: { endpoints: Endpoints; at: number } | undefined;
  private failed: { error: unknown; at: number } | undefined;
  private keys: KeySet | undefined;
  /** How many fetches of the key set have begun, and when the last one did. */
  private keyFetches = 0;
  private keysAsked = -Infinity;

  constructor(readonly provider: Provider) {}

  private failure(what: string, cause?: unknown): AppError {
    const error = new AppError(`Sign-in with ${this.provider.id} failed: ${what}`, 502, {
      errorCode: "EXP2008",
    });
    if (cause) error.cause = describeCause(cause);
    return error;
  }

  /** Fetch JSON. `what` names the request in a failure. */
  private async json(what: string, url: string, init: RequestInit = {}): Promise<unknown> {
    let response: Response;
    let text: string | undefined;
    try {
      response = await fetch(url, {
        ...init,
        headers: { accept: "application/json", "user-agent": "expressots-auth", ...init.headers },
        // A redirect would carry the secret or the token somewhere else.
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT),
      });
      text = await readAtMost(response);
    } catch (error) {
      throw this.failure(`${what} did not answer.`, error);
    }
    if (text === undefined) throw this.failure(`${what} sent more than 1 MiB.`);
    const body = parsed(text);
    const code = isObject(body) && typeof body.error === "string" ? body.error : undefined;
    if (!response.ok || code !== undefined) {
      const fix =
        code !== undefined && Object.hasOwn(TOKEN_ERRORS, code) ? ` ${TOKEN_ERRORS[code]}` : "";
      throw this.failure(`${what} answered with an error (HTTP ${response.status}).${fix}`);
    }
    if (!isObject(body)) throw this.failure(`${what} did not answer with JSON.`);
    return body;
  }

  /** The provider's endpoints: its own, or from its discovery document. */
  async endpoints(): Promise<Endpoints> {
    const { endpoints } = this.provider;
    if (endpoints) return endpoints;
    if (this.found && Date.now() - this.found.at < CACHE_FOR) return this.found.endpoints;
    if (this.failed && Date.now() - this.failed.at < FAILED_FOR) throw this.failed.error;
    return this.discovered();
  }

  private readonly discovered = shared(async (): Promise<Endpoints> => {
    try {
      const endpoints = await this.discover(this.provider.issuer ?? "");
      this.found = { endpoints, at: Date.now() };
      return endpoints;
    } catch (error) {
      this.failed = { error, at: Date.now() };
      throw error;
    }
  });

  private async discover(issuer: string): Promise<Endpoints> {
    const url = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
    const document = (await this.json("its discovery document", url)) as Json;
    // OpenID Connect Discovery 1.0, section 4.3: or another issuer could speak for this one.
    if (document.issuer !== issuer)
      throw this.failure(
        "its discovery document names another issuer. Set issuer exactly as the document writes it.",
      );
    const {
      authorization_endpoint: authorization,
      token_endpoint: token,
      jwks_uri: keys,
      token_endpoint_auth_methods_supported: methods,
    } = document;
    if (!isSafeUrl(authorization) || !isSafeUrl(token) || !isSafeUrl(keys))
      throw this.failure("its discovery document lacks an https endpoint.");
    const secretIn =
      Array.isArray(methods) && !methods.includes("client_secret_basic") ? "post" : "basic";
    return { authorization, token, keys, secretIn };
  }

  /**
   * The key `find` picks from the provider's key set. When the kept set lacks
   * it, a set whose fetch began after this call decides: an earlier one can
   * be older than the key that signed the token.
   */
  private async publicKey(
    url: string,
    find: (keys: ReadonlyArray<PublicKey>) => PublicKey | undefined,
  ): Promise<PublicKey | undefined> {
    const before = this.keyFetches;
    let keys = this.keys;
    if (!keys || Date.now() - keys.at >= CACHE_FOR) keys = await this.fetchKeys(url, false);
    for (;;) {
      const key = find(keys.list);
      if (key || keys.nth > before) return key;
      keys = await this.fetchKeys(url, true);
    }
  }

  /** `apart`: not within {@link KEYS_APART} of the last fetch, for a key the kept set lacks. */
  private readonly fetchKeys = shared(async (url: string, apart: boolean): Promise<KeySet> => {
    const begun = this.keyFetches;
    const wait = apart ? this.keysAsked + KEYS_APART - Date.now() : 0;
    if (wait > 0) {
      // Never longer, also when the clock was set back.
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, KEYS_APART)));
      // On Workers another request may have fetched the set meanwhile.
      if (this.keys && this.keys.nth > begun) return this.keys;
    }
    const nth = ++this.keyFetches;
    this.keysAsked = Date.now();
    const { keys } = (await this.json("its key set", url)) as Json;
    if (!Array.isArray(keys)) throw this.failure("its key set has no keys.");
    const answer = { list: keys.filter(isObject), at: Date.now(), nth };
    // On Workers a fetch that began later may have ended first.
    if (!this.keys || this.keys.nth < nth) this.keys = answer;
    return answer;
  });

  /** Exchange a code, and find out who signed in. */
  async userOf(sent: {
    code: string;
    verifier: string;
    nonce: string;
    redirectUri: string;
  }): Promise<ProviderUser> {
    const { provider } = this;
    const clientId = provider.clientId as string;
    const clientSecret = provider.clientSecret as string;
    const endpoints = await this.endpoints();
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code: sent.code,
      redirect_uri: sent.redirectUri,
      code_verifier: sent.verifier,
      client_id: clientId,
    });
    const headers: Record<string, string> = {};
    if (endpoints.secretIn === "basic")
      headers.authorization = `Basic ${btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`)}`;
    else form.set("client_secret", clientSecret);
    const tokens = (await this.json("its token endpoint", endpoints.token, {
      method: "POST",
      headers,
      body: form,
    })) as Json;

    const user =
      provider.issuer === undefined
        ? await this.userFromApi(tokens.access_token)
        : await this.userFromIdToken(tokens.id_token, endpoints, sent.nonce);
    if (!user.subject) throw this.failure("it did not say who the user is.");
    return user;
  }

  private async userFromApi(token: unknown): Promise<ProviderUser> {
    if (typeof token !== "string") throw this.failure("its token endpoint sent no access token.");
    // fetch() refuses such a header with a message that quotes it.
    if (!/^[\x21-\x7e]+$/.test(token))
      throw this.failure("its token endpoint sent an access token that is not visible ASCII.");
    const get = async (url: string): Promise<unknown> => {
      if (!isSafeUrl(url)) throw this.failure("user() asked for a URL that is not https.");
      return this.json("its API", url, { headers: { authorization: `Bearer ${token}` } });
    };
    try {
      return await this.provider.user!(get);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw this.failure("its API answered in a form this provider does not read.");
    }
  }

  private async userFromIdToken(
    token: unknown,
    endpoints: Endpoints,
    nonce: string,
  ): Promise<ProviderUser> {
    if (typeof token !== "string") throw this.failure("its token endpoint sent no ID token.");
    const { issuer, clientId } = this.provider as { issuer: string; clientId: string };
    try {
      const claims = await verifyIdToken(token, { issuer, clientId, nonce }, (find) =>
        this.publicKey(endpoints.keys as string, find),
      );
      const text = (value: unknown): string | undefined =>
        typeof value === "string" ? value : undefined;
      return {
        subject: claims.sub as string,
        name: text(claims.name),
        email: text(claims.email),
        emailVerified: claims.email_verified === true || claims.email_verified === "true",
        claims,
      };
    } catch (error) {
      if (error instanceof TokenRefused)
        throw this.failure(`its ID token was refused: ${error.message}.`);
      throw error;
    }
  }
}
