// Run by Node itself, with no compiler (type stripping): the data style
// needs nothing but the built package. src/next/no-compiler.spec.ts
// starts it and reads what it prints.
import {
  createApp,
  createModule,
  defineController,
  token,
} from "@expressots/core/next";

const GREETING = token<string>("GREETING");

const Hello = defineController("/hello", {
  name: "Hello",
  deps: { greeting: GREETING },
  routes: (route) => ({
    say: route.GET("/:name", {}, ({ params }, { greeting }) => ({
      text: `${greeting}, ${params.name}`,
    })),
  }),
});

const app = createApp(
  createModule([Hello, { provide: GREETING, useValue: "Hello" }], {
    name: "Root",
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
