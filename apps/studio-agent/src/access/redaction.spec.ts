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
  redactQuery,
  redactText,
  redactUrl,
  withoutRedactedParams,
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

describe("redactUrl", () => {
  it.each([
    ["/reset?token=abc", "/reset?token=[REDACTED]"],
    ["/r?a=1&token=abc&b=2#top", "/r?a=1&token=[REDACTED]&b=2#top"],
    ["https://app.test/r?token=abc", "https://app.test/r?token=[REDACTED]"],
    ["/r?token=a&token=b", "/r?token=[REDACTED]&token=[REDACTED]"],
    ["/r?token[]=a&token[0]=b", "/r?token[]=[REDACTED]&token[0]=[REDACTED]"],
    ["/r?user[password]=a=b?c", "/r?user[password]=[REDACTED]"],
    ["/r?password[a][b]=abc", "/r?password[a][b]=[REDACTED]"],
    ["/r?user%5Btoken%5D=abc", "/r?user%5Btoken%5D=[REDACTED]"],
    ["/r?%74oken=abc", "/r?%74oken=[REDACTED]"],
    ["/r?ACCESS_TOKEN=abc", "/r?ACCESS_TOKEN=[REDACTED]"],
    ["/r?token=it's%zz", "/r?token=[REDACTED]"],
    ["/r?%zz=1&token=abc%&%=1&=2", "/r?%zz=1&token=[REDACTED]&%=1&=2"],
    ["/r#access_token=abc&type=x", "/r#access_token=[REDACTED]&type=x"],
    [
      "/f?X-Amz-Signature=ab&sig=ab",
      "/f?X-Amz-Signature=[REDACTED]&sig=[REDACTED]",
    ],
    ["/f?X-Amz-Security-Token=ab", "/f?X-Amz-Security-Token=[REDACTED]"],
    ["/in?next=/r?token=abc", "/in?next=/r?token=[REDACTED]"],
    [
      "/in?next=%2Fr%3Fid%3D1%26token%3Dabc&x=1",
      "/in?next=%2Fr%3Fid%3D1%26token%3D%5BREDACTED%5D&x=1",
    ],
  ])("blanks the values in %s", (url, expected) => {
    expect(redactUrl(url)).toBe(expected);
    expect(redactUrl(expected)).toBe(expected);
  });

  it.each([
    "/items",
    "/token=abc/items?page=2",
    "/items?token",
    "/items?token=&password=",
    "/items?q=what+is+a+token%3F&nextPageToken=abc&tokenCount=3",
    "/items?caf%C3%A9=%C3%A9&bad=%zz&%E0%A4%A=1",
    "/in?next=%2Fitems%3Fpage%3D2",
  ])("keeps %s as it is", (url) => {
    expect(redactUrl(url)).toBe(url);
  });

  it.each(["code", "state", "key"])(
    "blanks %s only when its value looks generated",
    (name) => {
      expect(redactUrl(`/cb?${name}=4%2F0AbCdEfGhIjKlMnOp`)).toBe(
        `/cb?${name}=[REDACTED]`,
      );
      for (const word of ["DE", "open", "E11000", "home.header.title"]) {
        expect(redactUrl(`/cb?${name}=${word}`)).toBe(`/cb?${name}=${word}`);
      }
    },
  );

  it("takes linear time, whatever a long query is made of", () => {
    const pieces = [
      "a",
      "&",
      "?",
      "&a",
      "&a=",
      "?a=",
      "=",
      "%3D",
      "%",
      "[",
      "&token=x",
    ];
    for (const piece of pieces) {
      const url = `/r?${piece.repeat(200_000)}`;
      const start = performance.now();
      redactUrl(url);
      redactText(url);
      // Quadratic time would take minutes.
      expect(performance.now() - start).toBeLessThan(5000);
    }
  }, 60_000);
});

describe("redactText", () => {
  it.each([
    ["GET /r?token=abc 200 3ms", "GET /r?token=[REDACTED] 200 3ms"],
    ["{ url: '/r?token=abc', id: 1 }", "{ url: '/r?token=[REDACTED]', id: 1 }"],
    [
      '<a href="/r?a=1&amp;token=abc">',
      '<a href="/r?a=1&amp;token=[REDACTED]">',
    ],
    ['{\\"url\\":\\"/r?token=abc\\"}', '{\\"url\\":\\"/r?token=[REDACTED]\\"}'],
  ])("blanks the address in %s", (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it("leaves text without an address alone", () => {
    const text = "Which token? token=abc is not in an address";
    expect(redactText(text)).toBe(text);
  });
});

describe("redactQuery", () => {
  it("treats strings, arrays and nested objects as the address", () => {
    const query = {
      page: "2",
      token: ["a", "b"],
      "user[password]": "a",
      user: { name: "Ada", password: "a", tags: ["x"] },
      empty: "",
      password: "",
      code: ["DE", "4/0AbCdEfGhIjKlMnOp"],
      next: "/r?token=abc",
    };
    expect(redactQuery<unknown>(query)).toEqual({
      page: "2",
      token: REDACTED,
      "user[password]": REDACTED,
      user: { name: "Ada", password: REDACTED, tags: ["x"] },
      empty: "",
      password: "",
      code: ["DE", REDACTED],
      next: "/r?token=[REDACTED]",
    });
    expect(query.token).toEqual(["a", "b"]);
  });
});

describe("addresses in headers and bodies", () => {
  it("blanks them in any header and keeps the rest", () => {
    expect(
      redactHeaders<unknown>({
        referer: "https://app.test/r?token=it's",
        Location: "/r?token=abc",
        link: ["</r?page=2&token=abc>; rel=next"],
        "content-length": 12,
        accept: "*/*",
      }),
    ).toEqual({
      referer: "https://app.test/r?token=[REDACTED]",
      Location: "/r?token=[REDACTED]",
      link: ["</r?page=2&token=[REDACTED]>; rel=next"],
      "content-length": 12,
      accept: "*/*",
    });
  });

  it("blanks them in the strings of a body", () => {
    expect(redactBody({ instance: "/r?token=abc", code: 1 })).toEqual({
      instance: "/r?token=[REDACTED]",
      code: 1,
    });
    expect(redactBody("Cannot GET /r?token=abc")).toBe(
      "Cannot GET /r?token=[REDACTED]",
    );
  });
});

describe("withoutRedactedParams", () => {
  it.each([
    ["/r?token=[REDACTED]", "/r"],
    ["/r?a=1&token=[REDACTED]&b=&token=", "/r?a=1&b=&token="],
    ["/r?token=[REDACTED]#top", "/r#top"],
    ["/r?a=[REDACTED]x", "/r?a=[REDACTED]x"],
    ["/r", "/r"],
  ])("sends %s as %s", (url, expected) => {
    expect(withoutRedactedParams(url)).toBe(expected);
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
