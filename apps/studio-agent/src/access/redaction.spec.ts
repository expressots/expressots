import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  REDACTED,
  isRedacted,
  isSensitiveBodyKey,
  redactBody,
  redactCookies,
  redactHeaders,
} from "./redaction.js";
import { ensureStudioDirIgnored } from "./studio-dir.js";

describe("redactHeaders", () => {
  it("replaces credential values and keeps everything else", () => {
    const headers = {
      Authorization: "Bearer secret",
      cookie: "session=secret",
      "Set-Cookie": "session=secret; HttpOnly",
      "X-API-Key": "secret",
      "content-type": "application/json",
      "x-request-id": "abc",
    };

    expect(redactHeaders(headers)).toEqual({
      Authorization: REDACTED,
      cookie: REDACTED,
      "Set-Cookie": REDACTED,
      "X-API-Key": REDACTED,
      "content-type": "application/json",
      "x-request-id": "abc",
    });
  });

  it("does not mutate its input", () => {
    const headers = { authorization: "Bearer secret" };
    redactHeaders(headers);
    expect(headers.authorization).toBe("Bearer secret");
  });

  it("replaces a multi-value Set-Cookie as a whole", () => {
    const out = redactHeaders<string | string[]>({
      "set-cookie": ["a=1", "b=2"],
    });
    expect(out["set-cookie"]).toBe(REDACTED);
  });
});

describe("redactCookies", () => {
  it("keeps names and replaces every value", () => {
    expect(redactCookies({ session: "secret", theme: "dark" })).toEqual({
      session: REDACTED,
      theme: REDACTED,
    });
  });

  it("passes through an absent cookie map", () => {
    expect(redactCookies(undefined)).toBeUndefined();
  });
});

describe("redactBody", () => {
  it("replaces credential values at any depth and keeps the rest", () => {
    const body = {
      email: "alice@example.com",
      password: "secret",
      profile: { displayName: "Alice", client_secret: "secret" },
      sessions: [{ id: 1, refreshToken: "secret" }],
    };

    expect(redactBody(body)).toEqual({
      email: "alice@example.com",
      password: REDACTED,
      profile: { displayName: "Alice", client_secret: REDACTED },
      sessions: [{ id: 1, refreshToken: REDACTED }],
    });
    expect(body.password).toBe("secret");
  });

  it.each([
    "password",
    "newPassword",
    "current_password",
    "access_token",
    "accessToken",
    "Refresh-Token",
    "apiKey",
    "client_secret",
    "jwt",
  ])("treats %s as a credential", (key) => {
    expect(isSensitiveBodyKey(key)).toBe(true);
  });

  it.each(["email", "tokenCount", "nextPageToken", "passwordHint", "keyboard"])(
    "leaves %s alone",
    (key) => {
      expect(isSensitiveBodyKey(key)).toBe(false);
    },
  );

  it("returns non-JSON bodies untouched", () => {
    expect(redactBody("password=secret")).toBe("password=secret");
    expect(redactBody(undefined)).toBeUndefined();
    expect(redactBody(null)).toBeNull();
    const buffer = Buffer.from("x");
    expect(redactBody(buffer)).toBe(buffer);
  });

  it("keeps an absent credential absent", () => {
    expect(redactBody({ password: null })).toEqual({ password: null });
  });
});

describe("isRedacted", () => {
  it("recognises only the placeholder", () => {
    expect(isRedacted(REDACTED)).toBe(true);
    expect(isRedacted("Bearer secret")).toBe(false);
    expect(isRedacted(undefined)).toBe(false);
  });
});

describe("ensureStudioDirIgnored", () => {
  const created: string[] = [];
  const tempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-dir-"));
    created.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of created.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes an ignore-all file into a .studio directory", () => {
    const dir = path.join(tempDir(), ".studio");
    fs.mkdirSync(dir);

    ensureStudioDirIgnored(dir);

    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf-8")).toMatch(
      /^\*$/m,
    );
  });

  it("leaves an existing .gitignore alone", () => {
    const dir = path.join(tempDir(), ".studio");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, ".gitignore"), "custom\n");

    ensureStudioDirIgnored(dir);

    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf-8")).toBe(
      "custom\n",
    );
  });

  it("never touches a directory that is not named .studio", () => {
    const dir = tempDir();

    ensureStudioDirIgnored(dir);

    expect(fs.existsSync(path.join(dir, ".gitignore"))).toBe(false);
  });
});
