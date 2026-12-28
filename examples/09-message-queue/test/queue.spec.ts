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

    (mode === "memory" || url ? it : it.skip)(
        "logs a failed job by its id and the error's name, and nothing of the email",
        async () => {
            const { request, cleanup } = await start(url);
            const error = Object.assign(
                new TypeError(`Not sent: ${job.body}`),
                {
                    email: job,
                },
            );
            send.mockRejectedValueOnce(error);

            const { body } = await request
                .post("/api/jobs/email")
                .send(job)
                .expectStatus(202)
                .execute();
            // Redis runs the job again after a second.
            const runs = mode === "redis" ? 2 : 1;
            while (send.mock.calls.length < runs) await sleep(20);
            await cleanup();

            expect(logged.mock.calls).toEqual([
                [`Email job ${body.jobId} failed: TypeError`],
            ]);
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

it.each([
    ["a tab in the subject", { subject: "a\tb" }],
    ["a NUL in the subject", { subject: "a\0b" }],
    ["a subject of 201 characters", { subject: "x".repeat(201) }],
    ["a body of 10,001 characters", { body: "x".repeat(10_001) }],
    ["an address of 255", { to: `${"a".repeat(243)}@example.com` }],
])("answers 400 for %s", async (_case, change) => {
    const { request, cleanup } = await start();
    await request
        .post("/api/jobs/email")
        .send({ ...job, ...change })
        .expectStatus(400)
        .execute();
    await cleanup();
    expect(send).not.toHaveBeenCalled();
});

it("accepts each field at its longest", async () => {
    const { request, cleanup } = await start();
    const longest = {
        to: `${"a".repeat(242)}@example.com`,
        subject: "x".repeat(200),
        body: "x".repeat(10_000),
    };
    await request
        .post("/api/jobs/email")
        .send(longest)
        .expectStatus(202)
        .execute();
    await cleanup();
    expect(send).toHaveBeenCalledWith(longest);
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
