import { createTestApp } from "@expressots/core/testing";
import { app } from "../src/app";
import { PostgresProvider } from "../src/providers/postgres.provider";
import { RedisProvider } from "../src/providers/redis.provider";

// Both providers are replaced: the tests need no Docker and no database.
it.each([
    ["both answer", true, true, 200, "ok"],
    ["PostgreSQL is gone", false, true, 503, "degraded"],
    ["Redis is gone", true, false, 503, "degraded"],
])("when %s", async (_case, postgres, redis, code, status) => {
    const test = await createTestApp(app, {
        mockProviders: [
            {
                provide: PostgresProvider,
                useValue: { ping: async () => postgres },
            },
            { provide: RedisProvider, useValue: { ping: async () => redis } },
        ],
    });
    try {
        const { body } = await test.request
            .get("/api/health")
            .expectStatus(code)
            .execute();
        // The whole body: it does not say which one, or why.
        expect(body).toEqual({ status });
    } finally {
        await test.cleanup();
    }
});
