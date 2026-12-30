// The options of the serializers, over HTTP: @XmlOptions, @CsvOptions and
// @YamlOptions of a route, and `formatDefaults` of the application. And what is
// sent when a formatter fails.

import "reflect-metadata";
import {
  type AppContainer,
  type ContentNegotiationOptions,
  createTestApp,
  CreateModule,
  type IContentFormatter,
  Logger,
  XmlFormatter,
  type TestAppResult,
} from "@expressots/core";
import type { Response } from "express";
import { AppExpress } from "./application-express";
import {
  CsvOptions,
  XmlOptions,
  YamlOptions,
} from "./express-utils/content-negotiation-decorators";
import { controller, Get, response } from "./express-utils/decorators";

const users = [
  { id: 1, name: "Ana Lee", mail: "a@example.com" },
  { id: 2, name: "x;y", mail: "x@example.com" },
];

@controller("/users")
class UsersController {
  @Get("/") plain() {
    return users;
  }
  @Get("/xml")
  @XmlOptions({ rootElement: "users", itemElement: "user", attributes: ["id"] })
  xml() {
    return users;
  }
  @Get("/csv")
  @CsvOptions({ fields: ["name", "id"], delimiter: ";" })
  csv() {
    return users;
  }
  @Get("/csv-rows")
  @CsvOptions({
    includeHeaders: false,
    escape: false,
    transform: (row) => ({ line: `${(row as { name: string }).name},` }),
  })
  csvRows() {
    return users;
  }
  @Get("/address") address() {
    return { name: "Ana", address: { city: "Rio" } };
  }
  @Get("/yaml")
  @YamlOptions({ indent: 4 })
  yaml() {
    return this.address();
  }
  @Get("/pretty")
  @XmlOptions({ prettyPrint: true, xmlDeclaration: false, attributes: ["id"] })
  pretty() {
    return [{ id: 1, name: " Ana  Lee ", tags: ["a", "b>\n"], none: [], nothing: null }, {}];
  }
}

const down = (): never => {
  throw new Error("rates are down");
};
/** Formatters of an application, that fail at once and later. */
class PdfFormatter implements IContentFormatter {
  canFormat = (type: string) => type === "application/pdf";
  getContentType = () => "application/pdf";
  getSupportedTypes = () => ["application/pdf"];
  format(): string | Promise<string> {
    return down();
  }
}
class LatePdfFormatter extends PdfFormatter {
  format(): Promise<string> {
    return Promise.reject(new Error("rates are down"));
  }
}

@controller("/prices")
class PricesController {
  @Get("/")
  @CsvOptions({ fields: ["id"], transform: down })
  prices() {
    return [{ id: 1, cost: "s3cret" }];
  }
  @Get("/big") big(@response() res: Response) {
    res.app.set("json replacer", (_key: string, value: unknown) =>
      typeof value === "bigint" ? String(value) : value,
    );
    return { big: BigInt(12) };
  }
  @Get("/cycle") cycle(@response() res: Response) {
    res.app.set("json replacer", (key: string, value: unknown) =>
      key === "self" ? undefined : value,
    );
    const data: { id: number; self?: unknown } = { id: 1 };
    data.self = data;
    return data;
  }
  @Get("/entity") entity() {
    return new Order();
  }
  @Get("/no-text") noText() {
    return [unloaded()];
  }
  @Get("/no-text/fields")
  @CsvOptions({ fields: ["more"] })
  noTextFields() {
    return [unloaded()];
  }
}

/** An entity with a relation that is not loaded: only its JSON does without. */
const unloaded = () => ({
  id: 1,
  cost: "s3cret",
  get more(): unknown {
    throw new Error("not loaded");
  },
  toJSON: () => ({ id: 1 }),
});

/** An entity as an ORM makes it: it holds itself, and says what its JSON is. */
class Order {
  id = 1;
  self = this;
  toJSON() {
    return { id: this.id };
  }
}
/** A formatter that an application made from the framework's own. */
class OwnXmlFormatter extends XmlFormatter {
  override format = down;
}

let app: TestAppResult | undefined;
afterEach(() => app?.cleanup());

/** Start the application, and return a function that asks it for a format. */
async function serve(options?: ContentNegotiationOptions) {
  class App extends AppExpress {
    readonly modules: AppContainer = this.configContainer(
      [CreateModule([UsersController, PricesController])],
      {
        controllers: "listed",
      },
    );
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.addContentNegotiation(options);
    }
  }
  app = await createTestApp(App, { autoCleanup: false });
  return async (path: string, accept: string): Promise<string> => {
    const answer = await fetch(`${app!.baseUrl}/users${path}`, { headers: { accept } });
    expect(answer.headers.get("content-type")).toContain(accept);
    return answer.text();
  };
}

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

describe("the options of a route", () => {
  it.each(["application/xml", "text/xml"])("@XmlOptions, for %s", async (type) => {
    const get = await serve();
    expect(await get("/xml", type)).toBe(
      `${DECLARATION}<users>` +
        '<user id="1"><name>Ana Lee</name><mail>a@example.com</mail></user>' +
        '<user id="2"><name>x;y</name><mail>x@example.com</mail></user></users>',
    );
    // They are those of that route alone.
    expect(await get("/", type)).toContain("<root><item><id>1</id>");
  });

  it("@CsvOptions", async () => {
    const get = await serve();
    expect(await get("/csv", "text/csv")).toBe('name;id\nAna Lee;1\n"x;y";2');
    expect(await get("/csv-rows", "text/csv")).toBe("Ana Lee,\nx;y,");
    expect(await get("/", "text/csv")).toMatch(/^id,name,mail\n1,Ana Lee,a@example\.com\n/);
  });

  it("@YamlOptions", async () => {
    const get = await serve();
    expect(await get("/yaml", "application/yaml")).toBe("name: Ana\naddress:\n    city: Rio");
    expect(await get("/address", "application/yaml")).toBe("name: Ana\naddress:\n  city: Rio");
  });

  it("indents XML without a change to its values", async () => {
    const get = await serve();
    expect(await get("/pretty", "application/xml")).toBe(
      [
        "<root>",
        '  <item id="1">',
        "    <name> Ana  Lee </name>",
        "    <tags>",
        "      <item>a</item>",
        "      <item>b&gt;\n</item>",
        "    </tags>",
        "    <none></none>",
        "    <nothing></nothing>",
        "  </item>",
        "  <item></item>",
        "</root>",
      ].join("\n"),
    );
  });
});

describe("formatDefaults", () => {
  const formatDefaults = {
    xml: { rootElement: "list", itemElement: "entry", xmlDeclaration: false },
    csv: { delimiter: "|" },
    yaml: { quoteStrings: true },
  };

  it.each<[string, ContentNegotiationOptions]>([
    ["", {}],
    [", with the formatters listed", { formatters: [XmlFormatter] }],
    [", without the cache", { cacheFormatters: false }],
  ])("is for each route%s", async (_name, options) => {
    const get = await serve({ ...options, formatDefaults });
    for (const type of ["application/xml", "text/xml"]) {
      expect(await get("/", type)).toMatch(/^<list><entry><id>1<\/id>/);
    }
    expect(await get("/", "text/csv")).toMatch(/^id\|name\|mail\n1\|Ana Lee\|/);
    expect(await get("/address", "application/yaml")).toBe('name: "Ana"\naddress:\n  city: "Rio"');
  });

  it("gives way to the options of a route, one by one", async () => {
    const get = await serve({ formatDefaults });
    expect(await get("/xml", "application/xml")).toMatch(/^<users><user id="1">/);
    expect(await get("/csv", "text/csv")).toBe('name;id\nAna Lee;1\n"x;y";2');
    expect(await get("/yaml", "application/yaml")).toBe('name: "Ana"\naddress:\n    city: "Rio"');
  });

  it("leaves a formatter of the application its own options, which a route can change", async () => {
    class Listed extends XmlFormatter {
      constructor() {
        super({ rootElement: "mine", xmlDeclaration: false });
      }
    }
    const get = await serve({ formatDefaults, customFormatters: [Listed] });
    expect(await get("/", "application/xml")).toMatch(/^<mine><item><id>/);
    expect(await get("/xml", "application/xml")).toMatch(/^<users><user id="1">/);
  });
});

it("starts with the options that were taken out, which had no effect", async () => {
  const formatDefaults = { xml: { attributeMap: () => ({ a: "1" }) }, yaml: { lineWidth: 5 } };
  const get = await serve({ formatDefaults } as ContentNegotiationOptions);
  expect(await get("/address", "application/xml")).toContain("<root><name>Ana</name>");
  expect(await get("/address", "application/yaml")).toBe("name: Ana\naddress:\n  city: Rio");
});

it("sends each value of a list as YAML", async () => {
  const get = await serve();
  expect(await get("/", "application/yaml")).toBe(
    [
      "  -   id: 1",
      "      name: Ana Lee",
      '      mail: "a@example.com"',
      "  -   id: 2",
      "      name: x;y",
      '      mail: "x@example.com"',
    ].join("\n"),
  );
});

describe("a formatter that fails", () => {
  const ask = (path: string, accept: string) =>
    fetch(`${app!.baseUrl}/prices${path}`, { headers: { accept } });

  it.each<[string, string, Array<new () => IContentFormatter>]>([
    ["the transform of a route", "text/csv", []],
    ["a formatter", "application/pdf", [PdfFormatter]],
    ["a formatter that answers later", "application/pdf", [LatePdfFormatter]],
  ])("%s: 500, with the cause in the log and no data", async (_name, accept, customFormatters) => {
    const logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const environment = process.env.NODE_ENV;
    await serve({ customFormatters });
    process.env.NODE_ENV = "production";
    try {
      const answer = await ask("/", accept);
      const text = await answer.text();
      expect(answer.status).toBe(500);
      expect(answer.headers.get("content-type")).toContain("application/problem+json");
      expect(text).not.toMatch(/s3cret|rates are down/);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]).toContainEqual(
        expect.objectContaining({ message: "rates are down" }),
      );
    } finally {
      process.env.NODE_ENV = environment;
      logged.mockRestore();
    }
  });

  it("sends JSON when no formatter has the type, as before", async () => {
    await serve();
    const answer = await ask("/", "image/png");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual([{ id: 1, cost: "s3cret" }]);
  });

  it.each([
    ["XML", "/entity", "application/xml", [{ id: 1 }]],
    [
      "a browser",
      "/entity",
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      [{ id: 1 }],
    ],
    ["YAML", "/cycle", "application/yaml", [{ id: 1 }]],
    ["CSV", "/no-text", "text/csv", [[{ id: 1 }]]],
  ])(
    "%s of data that the framework's formatter cannot write is JSON",
    async (_name, path, accept, [data]) => {
      await serve();
      const answer = await ask(path, accept);
      expect(answer.status).toBe(200);
      expect(answer.headers.get("content-type")).toContain("application/json");
      expect(await answer.json()).toEqual(data);
    },
  );

  it.each([
    ["an application's own XmlFormatter", "/", "application/xml", [OwnXmlFormatter]],
    ["`fields` of a route", "/no-text/fields", "text/csv", []],
  ])("%s that fails is not answered with all the data", async (_name, path, accept, own) => {
    const logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    await serve({ customFormatters: own });
    const answer = await ask(path, accept);
    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toContain("s3cret");
    logged.mockRestore();
  });

  it('leaves JSON that needs the application\'s "json replacer" to Express', async () => {
    await serve();
    const answer = await ask("/big", "application/json");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ big: "12" });
  });
});
