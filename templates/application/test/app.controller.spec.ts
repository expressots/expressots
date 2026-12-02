import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core/testing";
import { afterAll, beforeAll, describe, it, expect } from "@jest/globals";
import { App } from "../src/app";

setupExpressoTSMatchers();

describe("AppController", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: { NODE_ENV: "test" },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    describe("GET /api/", () => {
        it("returns the welcome payload", async () => {
            await testApp.request
                .get("/api/")
                .expectStatus(200)
                .expectBody({ message: "Hello from ExpressoTS v4!" })
                .execute();
        });
    });

    describe("GET /api/health", () => {
        it("returns ok with uptime", async () => {
            const response = await testApp.request
                .get("/api/health")
                .expectStatus(200)
                .execute();

            expect(response.body).toMatchObject({
                status: "ok",
            });
            expect(typeof response.body.uptime).toBe("number");
        });
    });

    describe("POST /api/echo", () => {
        it("returns the message of a body that satisfies the schema", async () => {
            const response = await testApp.request
                .post("/api/echo")
                .send({ message: "hello" })
                .expectStatus(201)
                .execute();

            expect(response.body).toEqual({ message: "hello" });
        });

        it("answers a body that breaks the schema with 400 and names the field", async () => {
            const response = await testApp.request
                .post("/api/echo")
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
            const response = await testApp.request
                .get("/api/nowhere")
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
