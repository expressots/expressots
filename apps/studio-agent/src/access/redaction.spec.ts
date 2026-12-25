import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  REDACTED,
  isRedacted,
  nameKind,
  redactBody,
  redactCookies,
  redactHeaders,
  redactQuery,
  redactText,
  redactTypedBody,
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

  it("returns bodies without fields untouched", () => {
    expect(redactBody("The password is wrong")).toBe("The password is wrong");
    expect(redactBody(undefined)).toBeUndefined();
    expect(redactBody(null)).toBeNull();
    const buffer = Buffer.from("x");
    expect(redactBody(buffer)).toBe(buffer);
  });

  it("keeps an absent or empty credential as it is", () => {
    const body = { password: null, token: "" };
    expect(redactBody(body)).toEqual(body);
  });

  it("reads an instance the way it is stored", () => {
    class LoginDto {
      user = "ada";
      password = "abc";
      at = new Date(0);
    }
    expect(redactBody({ login: new LoginDto() })).toEqual({
      login: {
        user: "ada",
        password: REDACTED,
        at: "1970-01-01T00:00:00.000Z",
      },
    });
  });
});

/*
 * The rule, name by name. "generated" is blanked only when the value looks
 * generated, "no count" unless it is a number.
 */
const NAMES: ReadonlyArray<
  ["blanked" | "readable" | "generated" | "no count", ReadonlyArray<string>]
> = [
  ["blanked", ["Authorization", "Proxy-Authorization"]],
  ["blanked", ["Cookie", "Set-Cookie", "jwt", "private_key", "passwd", "pwd"]],
  ["blanked", ["password", "newPassword", "current_password"]],
  ["blanked", ["password_confirmation", "passwordConfirm"]],
  ["blanked", ["confirm_password", "password1", "password2", "newPassword2"]],
  ["blanked", ["passphrase", "passcode"]],
  ["blanked", ["client_secret", "webhookSecret"]],
  ["blanked", ["secretKey", "secret_access_key", "ssh_private_key"]],
  ["blanked", ["apiKey", "X-API-Key", "maps_api_key"]],
  ["blanked", ["sig", "signature", "X-Amz-Signature", "hmac", "body_hmac"]],
  ["blanked", ["X-Hub-Signature-256", "X-Shopify-Hmac-Sha256"]],
  ["blanked", ["hmacSha1", "x-signature-sha256", "signature_sha512"]],
  ["readable", ["sha256", "contentSha256", "X-Amz-Content-Sha256"]],
  ["blanked", ["otp", "OTP"]],
  ["blanked", ["token", "access_token", "accessToken", "Refresh-Token"]],
  ["blanked", ["inviteToken", "verification_token", "deviceToken"]],
  ["blanked", ["X-Auth-Token", "X-CSRF-Token", "X-XSRF-TOKEN"]],
  ["blanked", ["X-Amz-Security-Token", "INVITETOKEN", "resettoken"]],
  // The word before `token` counts, not the letters.
  ["blanked", ["developerToken", "developer-token", "asyncToken"]],
  ["blanked", ["nextRefreshToken", "syncAuthToken", "pageAccessToken"]],
  ["blanked", ["user[password]", "token[]", "auth.token", "amp;token"]],
  ["blanked", ["tokens[access]", "auth.tokens.refresh"]],

  ["readable", ["pageToken", "page_token", "nextPageToken", "nextpagetoken"]],
  ["readable", ["next_token", "NextToken", "prevPageToken", "previousToken"]],
  ["readable", ["cursorToken", "cursor_token", "paginationToken"]],
  ["readable", ["continuationToken", "NextContinuationToken"]],
  ["readable", ["syncToken", "nextSyncToken", "NEXT_SYNC_TOKEN"]],
  ["readable", ["$skiptoken", "$deltatoken"]],
  ["readable", ["max_tokens", "maxTokens", "totalTokens", "tokenCount"]],
  ["readable", ["max_token", "costPerToken", "price_per_token"]],
  ["readable", ["token_type", "tokenizer", "passwordHint", "otpLength"]],
  ["readable", ["email", "keyboard", "stateId", "postcode", "ticketId"]],
  ["readable", ["ticket[title]", "state.name"]],
  ["readable", ["passwordResetRequired", "password_updated_at"]],
  ["readable", ["passwordStrength", "secretary", "signatureCount"]],
  ["readable", ["public_key"]],

  ["generated", ["code", "state", "key", "ticket"]],
  ["generated", ["code[]", "ticket[0]", "oauth.state"]],
  ["no count", ["tokens", "tokens[]", "auth[tokens]"]],
];

describe("the names of credentials", () => {
  const decisions = NAMES.flatMap(([decision, names]) =>
    names.map((name) => [name, decision] as const),
  );
  const generated = "ST-1856339-aA5Yuvrxzpv8Tau1cYQ7";

  it.each(decisions)("%s: %s", (name, decision) => {
    // The same in all four places, for a word, a generated value, a number.
    const type = { "content-type": "application/x-www-form-urlencoded" };
    for (const value of ["abc", generated, "512"]) {
      const kept =
        decision === "blanked" ||
        (decision === "generated" && value === generated) ||
        (decision === "no count" && value !== "512")
          ? REDACTED
          : value;
      expect(redactHeaders({ [name]: value })).toEqual({ [name]: kept });
      expect(redactBody({ [name]: value })).toEqual({ [name]: kept });
      expect(redactQuery({ [name]: value })).toEqual({ [name]: kept });
      expect(redactUrl(`/r?${name}=${value}`)).toBe(`/r?${name}=${kept}`);
      expect(redactTypedBody(`${name}=${value}`, type)).toBe(`${name}=${kept}`);
    }
  });

  it("keeps amounts, and blanks a credential that is a number", () => {
    const usage = { max_tokens: 4096, totalTokens: 812, tokenCount: 3 };
    expect(redactBody({ usage, otp: 123456 })).toEqual({
      usage,
      otp: REDACTED,
    });
  });

  it("blanks `tokens` as a whole, but for a count", () => {
    const pair = { access: "abc", refresh: "def" };
    expect(
      redactBody([
        { tokens: pair },
        { tokens: "abc" },
        { tokens: ["abc", pair] },
        { tokens: 512 },
      ]),
    ).toEqual([
      { tokens: REDACTED },
      { tokens: REDACTED },
      { tokens: [REDACTED, REDACTED] },
      { tokens: 512 },
    ]);
  });

  it("keeps the text and the fields of a ticket", () => {
    const body = {
      ticket: { id: "7d1c2f0e-1111", title: "Printer on floor 3 is broken" },
      state: "waiting for approval 2 since Monday",
    };
    expect(redactBody(body)).toEqual(body);
    const url = "/t?ticket=Printer+on+floor+3+is+broken";
    expect(redactUrl(url)).toBe(url);
  });

  it("takes linear time on a long name", () => {
    for (const piece of [
      "a",
      "A",
      "aA",
      "_",
      "[",
      "a.",
      "0",
      " ",
      "password1",
    ]) {
      const start = performance.now();
      nameKind(`${piece.repeat(300_000)}token`);
      nameKind(`${piece.repeat(300_000)}x`);
      nameKind(`password${piece.repeat(300_000)}x`);
      // Quadratic time would take minutes.
      expect(performance.now() - start).toBeLessThan(5000);
    }
  }, 60_000);
});

describe("redactTypedBody", () => {
  const form = (body: unknown, type = "application/x-www-form-urlencoded") =>
    redactTypedBody(body, { "Content-Type": type });

  it.each([
    ["password=abc", "password=[REDACTED]"],
    ["user=ada&password=abc&page=2", "user=ada&password=[REDACTED]&page=2"],
    [
      "user%5Bpassword%5D=abc&a=%C3%A9",
      "user%5Bpassword%5D=[REDACTED]&a=%C3%A9",
    ],
    ["token=a&token=b", "token=[REDACTED]&token=[REDACTED]"],
    // Not separators in a form, so the whole value goes.
    ["password=a#b?c=d=e&x=1", "password=[REDACTED]&x=1"],
    ["note=a#b?c&next=/r?token=abc", "note=a#b?c&next=/r?token=[REDACTED]"],
    ["password=&user=ada&token", "password=&user=ada&token"],
    ["", ""],
  ])("blanks the fields of the form %s", (body, expected) => {
    expect(form(body)).toBe(expected);
    expect(form(expected)).toBe(expected);
  });

  it("goes by the content type, whatever its case and parameters", () => {
    const type = "Application/X-WWW-Form-Urlencoded; charset=UTF-8";
    expect(form("password=abc", type)).toBe("password=[REDACTED]");
    expect(form("password=abc", "text/plain")).toBe("password=abc");
    expect(redactTypedBody("password=abc", undefined)).toBe("password=abc");
  });

  it.each([
    "text/plain",
    "application/json",
    "application/x-www-form-urlencoded",
  ])("blanks the fields of JSON that no parser read, sent as %s", (type) => {
    expect(form('{"user":"ada", "password":"abc"}', type)).toBe(
      '{"user":"ada","password":"[REDACTED]"}',
    );
    // Nothing to blank: the text as it was written.
    expect(form('[ 1.0, {"page":2} ]', type)).toBe('[ 1.0, {"page":2} ]');
    expect(form("{ no json", type)).toBe("{ no json");
  });

  it("reads the text fields a parser made of a multipart form", () => {
    // multer gives an object without a prototype.
    const fields = Object.assign(Object.create(null) as object, {
      user: "ada",
      password: "abc",
    });
    expect(form(fields, "multipart/form-data; boundary=x")).toEqual({
      user: "ada",
      password: REDACTED,
    });
  });

  it("replaces the text of a multipart form as a whole", () => {
    const text = '--x\r\nContent-Disposition: form-data; name="a"\r\n\r\n1';
    expect(form(text, "multipart/form-data; boundary=x")).toBe(REDACTED);
  });

  it("takes linear time on a long form", () => {
    for (const piece of ["a", "&", "=", "a=", "&a", "%", "#?", "&token=x"]) {
      const start = performance.now();
      form(piece.repeat(200_000));
      // Quadratic time would take minutes.
      expect(performance.now() - start).toBeLessThan(5000);
    }
  }, 60_000);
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
