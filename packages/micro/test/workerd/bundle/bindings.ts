import { micro } from "@expressots/micro";
import { cloudflareBindings, servicesOf } from "@expressots/micro/cloudflare";
import type { Env } from "../src/env";

const bindings = cloudflareBindings<Env>();
const Settings = bindings.kv("SETTINGS");
const Database = bindings.d1("DB");
const Files = bindings.r2("FILES");
const Jobs = bindings.queue("JOBS");

const app = micro<Env>({ globalPrefix: "/api" });
app.get("/", (request, ctx) => {
  const services = servicesOf(ctx.env);
  return {
    kv: services.has(Settings),
    d1: services.has(Database),
    r2: services.has(Files),
    queue: services.has(Jobs),
  };
});
app.get("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
app.post("/users", async (request, ctx) => ctx.body());

export default { fetch: app.handler };
