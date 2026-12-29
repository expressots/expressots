// The names of the elements in an answer as XML.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  XmlFormatter,
  type Middleware,
  type AppContainer,
  type TestAppResult,
} from "@expressots/core";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { body, controller, Post } from "./express-utils/decorators";

@controller("/echo")
class EchoController {
  @Post("/")
  echo(@body() sent: unknown) {
    return sent;
  }
}

class ListFormatter extends XmlFormatter {
  constructor() {
    super({ rootElement: "my list", itemElement: "1 item", attributes: ["the id"] });
  }
}

const appWith = (formatter?: typeof ListFormatter) =>
  class extends AppExpress {
    readonly modules: AppContainer = this.configContainer([CreateModule([EchoController])], {
      controllers: "listed",
    });
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      const middleware = this.Middleware as Middleware;
      middleware.parse();
      middleware.addContentNegotiation(formatter && { customFormatters: [formatter] });
    }
  };

let app: TestAppResult | undefined;
afterEach(() => app?.cleanup());

const xml = async (sent: unknown): Promise<string> => {
  const response = await fetch(`${app!.baseUrl}/echo`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/xml" },
    body: JSON.stringify(sent),
  });
  expect(response.headers.get("content-type")).toContain("application/xml");
  return (await response.text()).split("\n").slice(1).join("\n");
};

it("replaces each character that an XML name cannot have", async () => {
  app = await createTestApp(appWith(), { autoCleanup: false });
  for (const [key, name] of [
    ["unit price", "unit_price"],
    ["a<b>&\"'/=c", "a_b______c"],
    ["2nd", "_2nd"],
    ["-a", "_-a"],
    [".a", "_.a"],
    ["·a", "_·a"],
    ["<a", "_a"],
    ["", "_"],
    ["a\n", "a_"],
    ["😀×", "😀_"],
  ]) {
    expect(await xml({ [key]: "x<" })).toBe(`<root><${name}>x&lt;</${name}></root>`);
  }
});

it("keeps a name that is valid", async () => {
  app = await createTestApp(appWith(), { autoCleanup: false });
  for (const key of ["name", "_id", "a-b.c1", "größe", "名前", "цена", "ns:a", "a·b", "𠀀"]) {
    expect(await xml({ [key]: 1 })).toBe(`<root><${key}>1</${key}></root>`);
  }
});

it("does so for nested names, attributes, the root and the items", async () => {
  app = await createTestApp(appWith(ListFormatter), { autoCleanup: false });
  expect(await xml({ "a b": [{ "the id": 'x"', "c d": null }] })).toBe(
    '<my_list><a_b><_1_item the_id="x&quot;"><c_d></c_d></_1_item></a_b></my_list>',
  );
});

// createTestApp() sets NODE_ENV to "test". This starts as an application's
// main.ts does, in a process of its own.
const application = `
import { writeFileSync } from "node:fs";
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

@controller("/prices")
class PricesController {
  @Get("/") list() { return { "unit price": 1, "2nd": 2, größe: 3 }; }
}
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([PricesController])]);
  globalConfiguration() {}
  async configureServices() { (this.Middleware as any).addContentNegotiation(); }
}
bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const answer = await fetch("http://127.0.0.1:" + port + "/prices", {
    headers: { accept: "application/xml" },
  });
  writeFileSync("results.json", JSON.stringify(await answer.text()));
  process.exit(0);
});
`;

it.each([undefined, "development"])(
  "does so with NODE_ENV %s",
  (environment) => {
    const run = runApplication({
      files: { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) },
      command: ["main.cjs"],
      // A variable without a value is left out of the process's environment.
      env: { PORT: "0", NODE_ENV: environment as string },
    });
    expect(run.results).toContain(
      "<root><unit_price>1</unit_price><_2nd>2</_2nd><größe>3</größe></root>",
    );
  },
  90_000,
);
