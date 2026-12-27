// The options of the serializers, over HTTP: @XmlOptions, @CsvOptions and
// @YamlOptions of a route, and `formatDefaults` of the application.

import "reflect-metadata";
import {
  type AppContainer,
  type ContentNegotiationOptions,
  createTestApp,
  CreateModule,
  XmlFormatter,
  type TestAppResult,
} from "@expressots/core";
import { AppExpress } from "./application-express";
import {
  CsvOptions,
  XmlOptions,
  YamlOptions,
} from "./express-utils/content-negotiation-decorators";
import { controller, Get } from "./express-utils/decorators";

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

let app: TestAppResult | undefined;
afterEach(() => app?.cleanup());

/** Start the application, and return a function that asks it for a format. */
async function serve(options?: ContentNegotiationOptions) {
  class App extends AppExpress {
    readonly modules: AppContainer = this.configContainer([CreateModule([UsersController])], {
      controllers: "listed",
    });
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.addContentNegotiation(options);
    }
  }
  app = await createTestApp(App, { autoCleanup: false });
  return async (path: string, accept: string): Promise<string> => {
    const response = await fetch(`${app!.baseUrl}/users${path}`, { headers: { accept } });
    expect(response.headers.get("content-type")).toContain(accept);
    return response.text();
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
