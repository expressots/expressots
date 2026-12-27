import { micro } from "@expressots/micro";
import { secureHeaders } from "@expressots/micro/middleware";
import { serve } from "@expressots/micro/node";

const USERS = [
    { id: "1", name: "Ada Lovelace", email: "ada@example.com" },
    { id: "2", name: "Grace Hopper", email: "grace@example.com" },
    { id: "3", name: "Margaret Hamilton", email: "margaret@example.com" },
];

export const app = micro();

app.use(secureHeaders());

app.get("/", () => ({
    name: "ExpressoTS Micro API",
    example: "13-micro-api",
    message: "Hello from ExpressoTS Micro API!",
    docs: "https://doc.expresso-ts.com/docs/guides/micro-runtime",
}));

app.get("/health", () => ({
    status: "ok",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
}));

app.get("/users", () => ({ users: USERS, count: USERS.length }));

const port = process.env.PORT || 3000;

/** The running server, which the test closes. */
export const server = serve(app, { port });

// In production, which an unset NODE_ENV is too, serve() logs the start itself.
server.then(() => {
    if ((process.env.NODE_ENV || "production") !== "production")
        console.log(`Listening on http://localhost:${port}`);
});
