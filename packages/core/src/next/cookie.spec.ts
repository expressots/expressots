import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import { FrameworkError } from "../diagnostics/framework-error";
import {
  cookie,
  createApp,
  createModule,
  defineController,
  type CookieOptions,
} from "./index";

const DEFAULTS = "Path=/; HttpOnly; Secure; SameSite=Lax";

const refusal = (
  name: string,
  value: unknown,
  options?: object,
): FrameworkError => {
  try {
    cookie(name, value as string, options as CookieOptions);
  } catch (error) {
    expect(error).toBeInstanceOf(FrameworkError);
    expect((error as FrameworkError).code).toBe("EXP4006");
    expect((error as FrameworkError).details.fix).toBeTruthy();
    return error as FrameworkError;
  }
  throw new Error("It was accepted.");
};

describe("cookie()", () => {
  it("is safe unless told otherwise", () => {
    expect(cookie("theme", "dark")).toBe(`theme=dark; ${DEFAULTS}`);
  });

  it("writes each option", () => {
    expect(
      cookie("theme", "dark", {
        maxAge: 60,
        path: "/shop",
        domain: "example.com",
        httpOnly: false,
        sameSite: "none",
        partitioned: true,
      }),
    ).toBe(
      "theme=dark; Path=/shop; Domain=example.com; Max-Age=60; Secure; SameSite=None; Partitioned",
    );
    expect(cookie("a", "b", { secure: false, sameSite: "strict" })).toBe(
      "a=b; Path=/; HttpOnly; SameSite=Strict",
    );
  });

  it("removes one with maxAge: 0", () => {
    expect(cookie("theme", "", { maxAge: 0 })).toBe(
      "theme=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
    );
  });

  it("stays HttpOnly and Secure unless given false itself", () => {
    const options = { httpOnly: null, secure: 0 } as unknown as CookieOptions;
    expect(cookie("a", "b", options)).toBe(`a=b; ${DEFAULTS}`);
    expect(cookie("a", "b", { secure: undefined, path: undefined })).toBe(
      `a=b; ${DEFAULTS}`,
    );
  });

  it("encodes a value, so it adds no attribute, cookie or header", () => {
    const value = "1; Domain=evil.test\r\nSet-Cookie: x=1, y=2";
    const text = cookie("a", value);
    expect(text).toBe(`a=${encodeURIComponent(value)}; ${DEFAULTS}`);
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[\x00-\x1f\x7f,]/);
    expect(text.split(";").length).toBe(DEFAULTS.split(";").length + 1);
  });

  it.each(["", "a b", "a=b", "a;b", "a\r\nb", "a\n", "é", 'a"', "a,b", "a/b"])(
    "refuses %p as a name, without showing it",
    (name) => {
      const { message } = refusal(name, "v");
      if (name.trim().length > 1) expect(message).not.toContain(name);
    },
  );

  it.each([
    ["not a string", 12345678],
    ["undefined", undefined],
    ["half a character", "hunter2\ud800"],
    ["over 4096 bytes with its name", `hunter2${"x".repeat(4090)}`],
    ["over 4096 bytes once encoded", `hunter2${"é".repeat(700)}`],
  ])("refuses a value that is %s, without showing it", (_, value) => {
    const { message } = refusal("session", value);
    expect(message).toContain("session");
    expect(message).not.toMatch(/hunter2|12345678/);
  });

  it("takes a name and value of 4096 bytes", () => {
    expect(cookie("name", "x".repeat(4092))).toContain("x; Path");
    refusal("name", "x".repeat(4093));
  });

  it.each([
    ["a", { secure: false, sameSite: "none" }, "secure: false"],
    ["a", { secure: false, partitioned: true }, "secure: false"],
    ["__Secure-a", { secure: false }, "secure: false"],
    ["__Host-a", { secure: false }, "secure: false"],
    ["__host-a", { secure: false }, "secure: false"],
    ["__Host-a", { path: "/x" }, "a path or domain"],
    ["__HOST-a", { domain: "example.com" }, "a path or domain"],
    ["a", { path: "/x; Domain=evil.test" }, "the path"],
    ["a", { path: "/x\r\nSet-Cookie: b=1" }, "the path"],
    ["a", { path: "/x\n" }, "the path"],
    ["a", { path: "x" }, "the path"],
    ["a", { path: "" }, "the path"],
    ["a", { path: "/é" }, "the path"],
    ["a", { domain: "example.com; Path=/x" }, "the domain"],
    ["a", { domain: "example.com\n" }, "the domain"],
    ["a", { domain: "https://example.com" }, "the domain"],
    ["a", { domain: "" }, "the domain"],
    ["a", { maxAge: 1.5 }, "the maxAge"],
    ["a", { maxAge: -1 }, "the maxAge"],
    ["a", { maxAge: NaN }, "the maxAge"],
    ["a", { maxAge: "1; Domain=x" }, "the maxAge"],
    ["a", { sameSite: "Lax; Domain=x" }, "the sameSite"],
    ["a", { sameSite: false }, "the sameSite"],
  ])("refuses %s with %j", (name, options, what) => {
    const { message } = refusal(name, "hunter2", options);
    expect(message).toContain(`cookie() cannot use ${what}`);
    expect(message).not.toContain("hunter2");
  });

  it("allows what the prefixes ask for", () => {
    expect(cookie("__Host-id", "1")).toBe(`__Host-id=1; ${DEFAULTS}`);
    expect(
      cookie("__Secure-id", "1", { path: "/x", domain: ".example.com" }),
    ).toContain("Domain=.example.com");
  });
});

describe("cookie() in a handler", () => {
  const VALUES = {
    plain: "dark",
    empty: "",
    unsafe: '1; Domain=x, "q"\r\n\t\\ =&%41',
    unicode: "café 🍪",
    json: JSON.stringify({ a: [1, "ü"] }),
  };
  const Theme = defineController("/", {
    name: "Theme",
    routes: (route) => ({
      set: route.POST("/", {}, () =>
        Response.json(
          { ok: true },
          {
            headers: Object.entries(VALUES).map(([name, value]) => [
              "set-cookie",
              cookie(name, value),
            ]),
          },
        ),
      ),
      read: route.GET("/", {}, ({ cookies }) => cookies),
    }),
  });

  it("is read back by `cookies` as it was written, over HTTP", async () => {
    const server = await serve(createApp([createModule([Theme])]), {
      port: 0,
      hostname: "127.0.0.1",
    });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      const sent = (
        await fetch(url, { method: "POST" })
      ).headers.getSetCookie();
      expect(sent).toHaveLength(Object.keys(VALUES).length);
      const back = await fetch(url, {
        headers: { cookie: sent.map((text) => text.split(";")[0]).join("; ") },
      });
      expect(await back.json()).toEqual(VALUES);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
