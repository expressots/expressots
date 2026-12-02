import { request } from "@expressots/core/testing";
import { AddressInfo } from "net";
import { app } from "../src/api";

describe("Micro API", () => {
    let api: ReturnType<typeof request>;

    beforeAll(async () => {
        await app.listen(0);
        const { port } = app.getHttpServer()!.address() as AddressInfo;
        api = request(`http://localhost:${port}`);
    });

    afterAll(async () => {
        await new Promise<void>((resolve) =>
            app.getHttpServer()!.close(() => resolve()),
        );
    });

    describe("GET /", () => {
        it("says hello", async () => {
            const response = await api.get("/").expectStatus(200).execute();

            expect(response.body).toBe("Hello from ExpressoTS Micro API!");
        });
    });

    describe("GET /health", () => {
        it("returns ok with uptime", async () => {
            const response = await api
                .get("/health")
                .expectStatus(200)
                .execute();

            expect(response.body).toMatchObject({ status: "ok" });
            expect(typeof response.body.uptime).toBe("number");
        });
    });

    describe("POST /echo", () => {
        it("returns the message of a body that satisfies the schema", async () => {
            const response = await api
                .post("/echo")
                .send({ message: "hello" })
                .expectStatus(200)
                .execute();

            expect(response.body).toEqual({ message: "hello" });
        });

        it("answers a body that breaks the schema with 400 and names the field", async () => {
            const response = await api
                .post("/echo")
                .send({ message: "" })
                .expectStatus(400)
                .execute();

            expect(response.headers["content-type"]).toContain(
                "application/problem+json",
            );
            expect(response.body).toMatchObject({
                title: "Validation Failed",
                status: 400,
                errorCode: "EXP3003",
            });
            expect(response.body.errors[0].field).toBe("message");
        });
    });

    describe("a route that does not exist", () => {
        it("is answered with a problem document", async () => {
            const response = await api
                .get("/nowhere")
                .expectStatus(404)
                .execute();

            expect(response.headers["content-type"]).toContain(
                "application/problem+json",
            );
            expect(response.body).toMatchObject({
                title: "Route Not Found",
                status: 404,
                errorCode: "EXP2003",
            });
        });
    });
});
