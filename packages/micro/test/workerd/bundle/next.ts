import { createApp, createModule, defineController } from "@expressots/core/next";

const Users = defineController("/", {
  name: "Users",
  routes: (route) => ({
    root: route.GET("/", {}, () => ({ ok: true })),
    user: route.GET("/users/:id", {}, ({ params }) => ({ id: params.id })),
    create: route.POST("/users", {}, ({ body }) => body),
  }),
});

const app = createApp(createModule([Users], { name: "Root" }), { prefix: "/api" });

export default { fetch: app.handler };
