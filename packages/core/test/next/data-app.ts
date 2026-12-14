// Run by Node itself, with no compiler (type stripping): the data style
// needs nothing but the built package. src/next/no-compiler.spec.ts
// starts it and reads what it prints.
import { createApp, module, controller, token } from "@expressots/core/next";

const GREETING = token<string>("GREETING");

const Hello = controller("/hello", {
  name: "Hello",
  deps: { greeting: GREETING },
  routes: (route) => ({
    say: route.get("/:name", {}, ({ params }, { greeting }) => ({
      text: `${greeting}, ${params.name}`,
    })),
  }),
});

const app = createApp(
  module({
    name: "Root",
    controllers: [Hello],
    providers: [{ provide: GREETING, useValue: "Hello" }],
  }),
);
const response = await app.handler(new Request("https://app.test/hello/Ada"));
console.log(
  JSON.stringify({
    status: response.status,
    body: await response.json(),
    routes: app.routes(),
  }),
);
