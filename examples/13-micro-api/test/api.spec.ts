import type { AddressInfo } from "node:net";
import { server } from "../src/api";

// jest.config.ts sets PORT=0: any free port.
let base: string;
beforeAll(async () => {
    const { port } = (await server).address() as AddressInfo;
    base = `http://localhost:${port}`;
});
afterAll(async () => {
    (await server).close();
});

it("GET / says what this is", async () => {
    const response = await fetch(`${base}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.json()).toMatchObject({ example: "13-micro-api" });
});

it("GET /health is ok", async () => {
    const response = await fetch(`${base}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
});

it("GET /users lists the users and their number", async () => {
    const { users, count } = await (await fetch(`${base}/users`)).json();
    expect(users[0]).toMatchObject({ id: "1", name: "Ada Lovelace" });
    expect(count).toBe(users.length);
});

it("answers an unknown path with a problem document", async () => {
    const response = await fetch(`${base}/nope`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ errorCode: "EXP2003" });
});
