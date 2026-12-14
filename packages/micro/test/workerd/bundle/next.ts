import { controller, createApp, module } from "@expressots/core/next";

const Users = controller("/", {
  name: "Users",
  routes: (route) => ({
    root: route.get("/", {}, () => ({ ok: true })),
    user: route.get("/users/:id", {}, ({ params }) => ({ id: params.id })),
    create: route.post("/users", {}, ({ body }) => body),
  }),
});

const app = createApp(module({ name: "Root", controllers: [Users] }), { prefix: "/api" });

export default { fetch: app.handler };
