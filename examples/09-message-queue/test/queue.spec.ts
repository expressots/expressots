import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { once } from "node:events";
import { AddressInfo, createServer, Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { App } from "../src/app";
import { QueueProvider } from "../src/providers/queue/queue.provider";

setupExpressoTSMatchers();

describe("Message queue", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            // Empty: in memory, also when the shell sets REDIS_URL.
            env: { NODE_ENV: "test", REDIS_URL: "" },
            autoCleanup: false,
            shutdown: true,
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

type Behaviour = "silent" | "freezes" | "works";

type Reply = string | Reply[];
const resp = (value: Reply): string =>
    Array.isArray(value)
        ? `*${value.length}\r\n${value.map(resp).join("")}`
        : `$${value.length}\r\n${value}\r\n`;

/**
 * As much of Redis as a BullMQ worker needs to get one job. "silent" never
 * answers, "freezes" stops once it has handed out the job, and "works" takes
 * 300 ms to note that the job is done.
 */
class FakeRedis {
    jobDone = false;
    private jobGiven = false;
    private readonly sockets: Socket[] = [];
    private readonly server = createServer((socket) => {
        this.sockets.push(socket);
        socket.on("error", () => undefined);
        socket.on("data", async (data) => {
            const commands = String(data).split(/^\*\d+\r\n/m);
            for (const command of commands.slice(1)) {
                const answer = await this.answer(command);
                if (answer) socket.write(answer);
                if (answer && /quit/i.test(command)) socket.end();
            }
        });
    });

    constructor(private readonly behaviour: Behaviour) {}

    async start(): Promise<string> {
        await once(this.server.listen(0, "127.0.0.1"), "listening");
        const { port } = this.server.address() as AddressInfo;
        return `redis://127.0.0.1:${port}`;
    }

    /** Resolves when the clients have closed every connection. */
    async allClosed(): Promise<void> {
        await new Promise((resolve) => this.server.close(resolve));
    }

    stop(): void {
        this.server.close();
        this.sockets.forEach((socket) => socket.destroy());
    }

    private async answer(command: string): Promise<string | undefined> {
        if (this.behaviour === "silent") return undefined;
        if (this.behaviour === "freezes" && this.jobGiven) return undefined;
        if (/^\$4\r\ninfo/i.test(command)) return resp("redis_version:7.2.0");
        if (/bzpopmin/i.test(command)) return undefined;
        if (!/^\$\d+\r\neval/i.test(command)) return "+OK\r\n";
        // Only the scripts that fetch and finish a job use the key "pc".
        if (!command.includes("bull:email:pc")) return resp([[], []]);
        if (this.jobGiven) {
            await sleep(300);
            this.jobDone = true;
            return resp([]);
        }
        this.jobGiven = true;
        const data = '{"to":"test@expressots.dev","subject":"Welcome"}';
        const job = ["name", "send-email", "data", data, "opts", "{}"];
        return resp([job, "1", "0", "0"]);
    }
}

describe("QueueProvider", () => {
    const { REDIS_URL, TEST_REDIS_URL } = process.env;
    let redis: FakeRedis | undefined;

    async function startWith(behaviour: Behaviour) {
        redis = new FakeRedis(behaviour);
        process.env.REDIS_URL = await redis.start();
        const queue = new QueueProvider();
        await queue.bootstrap();
        return { queue, redis };
    }

    async function jobRuns(queue: QueueProvider): Promise<void> {
        const jobs = () => queue.getProcessedJobs().length;
        for (let i = 0; i < 100 && jobs() === 0; i++) await sleep(20);
        expect(jobs()).toBe(1);
    }

    afterEach(() => {
        redis?.stop();
        redis = undefined;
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

    it("runs jobs in memory when Redis accepts and never answers", async () => {
        const { queue } = await startWith("silent");

        expect(queue.mode).toBe("memory");
        await queue.shutdown();
    }, 10_000);

    it("finishes the running job, then closes every connection", async () => {
        const { queue, redis } = await startWith("works");
        await jobRuns(queue);

        await queue.shutdown();

        expect(redis.jobDone).toBe(true);
        await redis.allClosed();
    });

    it("shuts down when Redis is lost during a job", async () => {
        const { queue, redis } = await startWith("freezes");
        await jobRuns(queue);

        await queue.shutdown();
        await redis.allClosed();
    }, 10_000);

    (TEST_REDIS_URL ? it : it.skip)("runs jobs through Redis", async () => {
        process.env.REDIS_URL = TEST_REDIS_URL;
        const queue = new QueueProvider();
        await queue.bootstrap();
        const { mode } = queue;

        const payload = { to: "test@expressots.dev", subject: "Welcome" };
        const { id } = await queue.enqueueEmail(payload);
        const processed = () =>
            queue.getProcessedJobs().find((job) => job.id === id);
        for (let i = 0; i < 100 && !processed(); i++) await sleep(20);
        await queue.shutdown();

        expect(mode).toBe("redis");
        expect(processed()?.payload).toEqual(payload);
    });
});
