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

export class ProviderClient {
  // Values, never promises: a Worker cannot await another request's fetch.
  private found: { endpoints: Endpoints; at: number } | undefined;
  private failed: { error: unknown; at: number } | undefined;
  private keys: { list: ReadonlyArray<PublicKey>; at: number } | undefined;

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
    const { endpoints, issuer = "" } = this.provider;
    if (endpoints) return endpoints;
    if (this.found && Date.now() - this.found.at < CACHE_FOR) return this.found.endpoints;
    if (this.failed && Date.now() - this.failed.at < FAILED_FOR) throw this.failed.error;
    try {
      const found = await this.discover(issuer);
      this.found = { endpoints: found, at: Date.now() };
      return found;
    } catch (error) {
      this.failed = { error, at: Date.now() };
      throw error;
    }
  }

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

  private async publicKeys(url: string, fresh: boolean): Promise<ReadonlyArray<PublicKey>> {
    if (!fresh && this.keys && Date.now() - this.keys.at < CACHE_FOR) return this.keys.list;
    const { keys } = (await this.json("its key set", url)) as Json;
    if (!Array.isArray(keys)) throw this.failure("its key set has no keys.");
    this.keys = { list: keys.filter(isObject), at: Date.now() };
    return this.keys.list;
  }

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
      const claims = await verifyIdToken(token, { issuer, clientId, nonce }, (fresh) =>
        this.publicKeys(endpoints.keys as string, fresh),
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
