import { createTestApp } from "@expressots/core/testing";
import { setTimeout as sleep } from "node:timers/promises";
import { app } from "../src/app";
import { ENV } from "../src/env";
import { MailerProvider } from "../src/providers/mailer.provider";

const job = { to: "ada@example.com", subject: "Welcome", body: "Hello" };
const { TEST_REDIS_URL } = process.env;

// The queue runs as it is; the mailer and REDIS_URL are replaced.
const send = jest.fn<Promise<void>, [typeof job]>();
const start = (REDIS_URL?: string) =>
    createTestApp(app, {
        mockProviders: [
            { provide: MailerProvider, useValue: { send } },
            { provide: ENV, useValue: { REDIS_URL } },
        ],
    });

let logged: jest.SpyInstance;
beforeEach(() => {
    send.mockReset().mockResolvedValue();
    jest.spyOn(console, "info").mockImplementation();
    logged = jest.spyOn(console, "error").mockImplementation();
});
afterEach(() => jest.restoreAllMocks());

describe.each([
    ["memory", undefined],
    ["redis", TEST_REDIS_URL],
])("in the mode %s", (mode, url) => {
    (mode === "memory" || url ? it : it.skip)(
        "answers 202, and the stop waits for the job that runs",
        async () => {
            const { request, cleanup } = await start(url);
            let finished = false;
            const started = new Promise<void>((resolve) =>
                send.mockImplementation(async () => {
                    resolve();
                    await sleep(200);
                    finished = true;
                }),
            );

            const { body } = await request
                .post("/api/jobs/email")
                .send({ ...job, from: "chosen-by-the-caller@example.com" })
                .expectStatus(202)
                .execute();
            await started;
            expect(finished).toBe(false);
            await cleanup();

            expect(finished).toBe(true);
            expect(body).toEqual({
                jobId: expect.any(String),
                queue: "email",
                mode,
                status: "queued",
            });
            // Only what the schema lists is in the job.
            expect(send).toHaveBeenCalledWith(job);
        },
    );
});

it("answers 400 for a body that breaks the schema, and queues nothing", async () => {
    const { request, cleanup } = await start();

    const { body } = await request
        .post("/api/jobs/email")
        .send({ to: "nobody", subject: "Hi\r\nBcc: eve@example.com" })
        .expectStatus(400)
        .execute();
    await cleanup();

    expect(body.errors.map((error: { field: string }) => error.field)).toEqual([
        "to",
        "subject",
    ]);
    expect(send).not.toHaveBeenCalled();
});

it("in memory, runs the next job after one that failed", async () => {
    const { request, cleanup } = await start();
    send.mockRejectedValueOnce(new Error("The mail service is down"));

    for (let i = 0; i < 2; i++)
        await request
            .post("/api/jobs/email")
            .send(job)
            .expectStatus(202)
            .execute();
    await cleanup();

    expect(send).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(1);
});

it("does not start when Redis does not answer", async () => {
    await expect(start("redis://127.0.0.1:1")).rejects.toThrow();
});
