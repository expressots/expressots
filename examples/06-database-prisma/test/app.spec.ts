import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { App } from "../src/app";
import { PrismaProvider } from "../src/providers/prisma.provider";
import { UserRepository } from "../src/users/user.repository";

setupExpressoTSMatchers();

// Needs no database: only the calls that reach one are replaced, so the
// container still creates the controller, the repository and the provider.
describe("The application without a database", () => {
    const connect = jest
        .spyOn(PrismaProvider.prototype, "bootstrap")
        .mockResolvedValue(undefined);
    jest.spyOn(UserRepository.prototype, "list").mockResolvedValue([]);
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: {
                NODE_ENV: "test",
                DATABASE_URL: "postgresql://nobody@localhost:1/none",
            },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    it("starts, and connects once", () => {
        expect(connect).toHaveBeenCalledTimes(1);
    });

    it("answers a request that goes through the repository", async () => {
        const response = await testApp.request
            .get("/api/users")
            .expectStatus(200)
            .execute();

        expect(response.body).toEqual([]);
    });
});
