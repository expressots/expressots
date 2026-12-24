import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
} from "@jest/globals";
import { App } from "../src/app";
import { QueueProvider } from "../src/providers/queue/queue.provider";

setupExpressoTSMatchers();

describe("Message queue", () => {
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

    it("POST /api/jobs/email enqueues an email job (in-memory fallback)", async () => {
        const response = await testApp.request
            .post("/api/jobs/email")
            .send({
                to: "test@expressots.dev",
                subject: "Welcome",
                body: "Hello from the queue example",
            })
            .expectStatus(202)
            .execute();

        expect(response.body).toMatchObject({
            queue: "email",
            mode: "memory",
            status: "queued",
        });
        expect(typeof response.body.jobId).toBe("string");

        const queue = testApp.container.get(QueueProvider);
        expect(queue.mode).toBe("memory");
        expect(queue.getProcessedJobs()).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: response.body.jobId,
                    payload: expect.objectContaining({
                        to: "test@expressots.dev",
                        subject: "Welcome",
                    }),
                }),
            ]),
        );
    });

    it("queues the fields of the schema only", async () => {
        const job = { to: "test@expressots.dev", subject: "Welcome" };

        const { body } = await testApp.request
            .post("/api/jobs/email")
            .send({ ...job, from: "chosen-by-the-caller@example.com" })
            .expectStatus(202)
            .execute();

        const queue = testApp.container.get(QueueProvider);
        expect(queue.getMemoryJob(body.jobId)?.payload).toEqual(job);
    });

    it("answers 400 for a body that breaks the schema, and queues nothing", async () => {
        const queue = testApp.container.get(QueueProvider);
        const before = queue.getProcessedJobs().length;

        const rejected = await testApp.request
            .post("/api/jobs/email")
            .send({ to: "nobody", subject: "" })
            .expectStatus(400)
            .execute();

        expect(
            rejected.body.errors.map((error: { field: string }) => error.field),
        ).toEqual(["to", "subject"]);
        expect(queue.getProcessedJobs()).toHaveLength(before);
    });
});

describe("QueueProvider", () => {
    const { REDIS_URL } = process.env;

    afterEach(() => {
        if (REDIS_URL === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = REDIS_URL;
    });

    it("runs jobs in memory when Redis does not answer", async () => {
        process.env.REDIS_URL = "redis://127.0.0.1:1";
        const queue = new QueueProvider();

        await queue.bootstrap();

        expect(queue.mode).toBe("memory");
        await queue.shutdown();
    });
});
