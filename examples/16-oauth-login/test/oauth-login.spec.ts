import {
  createTestApp,
  setupExpressoTSMatchers,
  TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { App } from "../src/app";

setupExpressoTSMatchers();

const ID_TOKEN_PAYLOAD = {
  sub: "google-user-99",
  email: "grace@example.com",
  name: "Grace Hopper",
};

function fakeIdToken(payload: Record<string, unknown>): string {
  const enc = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${enc({ alg: "RS256", typ: "JWT" })}.${enc(payload)}.fakesig`;
}

describe("OAuth login flow", () => {
  let testApp: TestAppResult;
  let realFetch: typeof globalThis.fetch;

  beforeAll(async () => {
    realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        const body = new URLSearchParams(init?.body as string);
        if (!body.get("code_verifier")) {
          return new Response("missing verifier", { status: 400 });
        }
        return Response.json({
          access_token: "at-integration",
          id_token: fakeIdToken(ID_TOKEN_PAYLOAD),
        });
      }
      if (
        url.startsWith("http://localhost") ||
        url.startsWith("http://127.0.0.1")
      ) {
        return realFetch(input as never, init);
      }
      return new Response("unexpected call: " + url, { status: 500 });
    }) as typeof fetch;

    testApp = await createTestApp(App, {
      env: {
        NODE_ENV: "test",
        SESSION_SECRET: "test-secret-at-least-32-chars-long!!",
        GOOGLE_CLIENT_ID: "test-client",
        GOOGLE_CLIENT_SECRET: "test-secret",
      },
      autoCleanup: false,
    });
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await testApp.cleanup();
  });

  it("rejects unauthenticated requests to /users/me", async () => {
    await testApp.request.get("/api/users/me").expectStatus(401).execute();
  });

  async function startLoginRaw(): Promise<{ state: string; location: string }> {
    // raw fetch with manual redirect handling: the fluent client follows
    // redirects, which would hide the 302 to Google.
    const response = await realFetch(`${testApp.baseUrl}/api/auth/google`, {
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    const location = response.headers.get("location")!;
    return { state: new URL(location).searchParams.get("state")!, location };
  }

  async function loginRaw(code: string, state: string): Promise<Response> {
    return realFetch(
      `${testApp.baseUrl}/api/auth/google/callback?code=${code}&state=${state}`,
      { redirect: "manual" },
    );
  }

  it("completes the full google login: redirect, callback, session cookie, guarded route", async () => {
    const { state, location } = await startLoginRaw();
    const redirectUrl = new URL(location);
    expect(redirectUrl.origin + redirectUrl.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(redirectUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(redirectUrl.searchParams.get("client_id")).toBe("test-client");

    const callbackResponse = await loginRaw("integration-code", state);
    expect(callbackResponse.status).toBe(302);
    expect(callbackResponse.headers.get("location")).toBe("/api/users/me");
    const setCookie = callbackResponse.headers.get("set-cookie")!;
    expect(setCookie).toContain("session=");
    expect(setCookie).toMatch(/[Hh]ttp[Oo]nly/);

    const sessionCookie = setCookie.split(";")[0];
    const meResponse = await testApp.request
      .get("/api/users/me")
      .set("Cookie", sessionCookie)
      .execute();
    expect(meResponse.status).toBe(200);
    expect(meResponse.body).toMatchObject({
      id: "google-user-99",
      email: "grace@example.com",
      provider: "google",
    });
  });

  it("rejects a replayed callback state", async () => {
    const { state } = await startLoginRaw();
    await loginRaw("c", state);
    const replay = await loginRaw("c", state);
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as { error: string }).error).toContain(
      "Invalid or expired state",
    );
  });

  it("guards /users/admin against non-admin sessions", async () => {
    const { state } = await startLoginRaw();
    const callback = await loginRaw("c", state);
    const sessionCookie = callback.headers.get("set-cookie")!.split(";")[0];
    const adminResponse = await testApp.request
      .get("/api/users/admin")
      .set("Cookie", sessionCookie)
      .execute();
    expect(adminResponse.status).toBe(403);
  });
});
