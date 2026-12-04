import { micro } from "@expressots/micro";

const app = micro({ globalPrefix: "/api" });
app.get("/", () => ({ ok: true }));
app.get("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
app.post("/users", async (request, ctx) => ctx.body());

export default { fetch: app.handler };
