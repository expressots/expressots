import { micro } from "@expressots/micro";
import { cloudflareBindings, servicesOf } from "@expressots/micro/cloudflare";
import type { Env, QueueJob } from "./env";

// For test/sign-in.spec.ts alone.
export { SignInApp, SignInProvider } from "./sign-in";

// The Worker of the adapter's acceptance suite
// (packages/adapter-express/test/cloudflare-bindings-worker), route for route,
// on @expressots/micro. test/bindings.spec.ts is that suite, unchanged.

const bindings = cloudflareBindings<Env>();
const Settings = bindings.kv("SETTINGS");
const QueueResults = bindings.kv("QUEUE_RESULTS");
const Database = bindings.d1("DB");
const Files = bindings.r2("FILES");
const Jobs = bindings.queue("JOBS");

const app = micro<Env>();

app.put("/kv/:key", async (request, ctx) => {
  await servicesOf(ctx.env)
    .get(Settings)
    .put(ctx.params.key, await ctx.body<string>());
});

app.get("/kv/:key", async (request, ctx) => {
  const value = await servicesOf(ctx.env).get(Settings).get(ctx.params.key);
  return value ?? new Response(null, { status: 404 });
});

app.post("/d1/items", async (request, ctx) => {
  const db = servicesOf(ctx.env).get(Database);
  await db.exec("CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const { id, value } = await ctx.body<{ id: string; value: string }>();
  await db.prepare("INSERT OR REPLACE INTO items (id, value) VALUES (?, ?)").bind(id, value).run();
  return db
    .prepare("SELECT id, value FROM items WHERE id = ?")
    .bind(id)
    .first<{ id: string; value: string }>();
});

app.put("/r2/:key", async (request, ctx) => {
  await servicesOf(ctx.env)
    .get(Files)
    .put(ctx.params.key, await ctx.body<string>());
});

app.get("/r2/:key", async (request, ctx) => {
  const object = await servicesOf(ctx.env).get(Files).get(ctx.params.key);
  return object === null ? new Response(null, { status: 404 }) : object.text();
});

app.post("/jobs/:key", async (request, ctx) => {
  await servicesOf(ctx.env)
    .get(Jobs)
    .send({ key: ctx.params.key, value: await ctx.body<string>() });
  return new Response(null, { status: 202 });
});

app.get("/jobs/:key", async (request, ctx) => {
  const value = await servicesOf(ctx.env).get(QueueResults).get(ctx.params.key);
  return value ?? new Response(null, { status: 404 });
});

// Binding presence is per request: `has()` answers from this request's env.
app.get("/has/:name", (request, ctx) => ({
  present: servicesOf(ctx.env).has(cloudflareBindings().kv(ctx.params.name)),
}));

export default {
  fetch: app.handler,
  async queue(batch: MessageBatch<QueueJob>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      await env.QUEUE_RESULTS.put(message.body.key, message.body.value.toUpperCase());
      message.ack();
    }
  },
} satisfies ExportedHandler<Env, QueueJob>;
