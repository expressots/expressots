// How a handler's `cookies` reads the names in a `Cookie` header: as the
// browser sent them, first in process and then over HTTP on Node.

import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import { GET, controller, createApp, createModule } from "./index";

@controller("/cookies")
class Cookies {
  @GET("/")
  read({ cookies }: { cookies: Record<string, string> }) {
    return cookies;
  }
}

const app = createApp([createModule([Cookies])]);

/** What a handler reads, whatever characters Node's `Headers` would refuse. */
async function read(cookie: string): Promise<unknown> {
  const request = new Request("https://app.test/cookies");
  request.headers.get = () => cookie;
  return (await app.handler(request)).json();
}

const SPACES = ["\u00a0", "\u2000", "\u3000", "\ufeff"];

describe("a cookie's name", () => {
  it.each(SPACES.map((space) => [space.charCodeAt(0).toString(16), space]))(
    "keeps U+%s in front of it and behind it",
    async (_, space) => {
      for (const other of [`${space}id`, `id${space}`]) {
        const both = { id: "1", [other]: "2" };
        expect(await read(`${other}=2; id=1`)).toEqual(both);
        expect(await read(`id=1; ${other}=2`)).toEqual(both);
        expect(await read(`${other}=2`)).toEqual({ [other]: "2" });
      }
    },
  );

  it("starts after the semicolon and its spaces, and ends at the equals sign", async () => {
    expect(await read("a=1;b=2;   c=3; d e=4")).toEqual({
      a: "1",
      b: "2",
      c: "3",
      "d e": "4",
    });
    // No browser sends these two.
    expect(await read("a =1; \tb=2")).toEqual({ "a ": "1", "\tb": "2" });
  });

  it("is never empty, and a part with no equals sign is no cookie", async () => {
    expect(await read("=1; =2; a; ; ;b=3;")).toEqual({ b: "3" });
    expect(await read("")).toEqual({});
  });

  it("leaves the value as it was read before", async () => {
    expect(await read('a= 1 ; b=\t"2"\t; c=x=y')).toEqual({
      a: "1",
      b: "2",
      c: "x=y",
    });
  });
});

describe("a cookie's name over HTTP", () => {
  let server: Server;
  beforeAll(async () => {
    server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
    });
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  /** The body of the answer; `cookie` goes out one byte per character. */
  const send = (cookie: string): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const { port } = server.address() as AddressInfo;
      const socket = connect(port, "127.0.0.1", () =>
        socket.write(
          `GET /cookies HTTP/1.1\r\nHost: a\r\nConnection: close\r\nCookie: ${cookie}\r\n\r\n`,
          "latin1",
        ),
      );
      let text = "";
      socket.setEncoding("utf8").on("data", (part) => (text += part));
      socket.on("error", reject);
      socket.on("end", () => resolve(JSON.parse(text.split("\r\n\r\n")[1])));
    });

  it("keeps the byte 0xA0 in front of it and behind it", async () => {
    for (const other of ["\xa0id", "id\xa0"]) {
      const both = { id: "1", [other]: "2" };
      expect(await send(`${other}=2; id=1`)).toEqual(both);
      expect(await send(`id=1; ${other}=2`)).toEqual(both);
    }
  });
});
