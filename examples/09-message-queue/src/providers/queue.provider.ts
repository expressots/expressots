import {
    inject,
    provideSingleton,
    type Bootstrap,
    type Shutdown,
} from "@expressots/core";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { ENV } from "../env";
import type { EmailJobDTO } from "../jobs/email-job.dto";
import { MailerProvider } from "./mailer.provider";

const logError = (error: Error): void => console.error("Email queue:", error);

// Not the message, nor the error itself: a mail library may put the email in them.
const logFailure = (id: string | undefined, error: Error): void =>
    console.error(`Email job ${id} failed: ${error?.name}`);

/** Runs email jobs one after another: through Redis, or in memory without REDIS_URL. */
@provideSingleton()
export class QueueProvider implements Bootstrap, Shutdown {
    private readonly url = inject(ENV).REDIS_URL;
    private readonly mailer = inject(MailerProvider);
    private redis?: { client: Redis; queue: Queue; worker: Worker };
    /** In memory: resolves when every job so far has run. */
    private jobs = Promise.resolve();

    get mode(): "redis" | "memory" {
        return this.url ? "redis" : "memory";
    }

    async bootstrap(): Promise<void> {
        if (!this.url) {
            console.info("Email jobs run in memory: REDIS_URL is not set");
            return;
        }
        // With these limits a request fails while Redis is gone. Without
        // them it would wait for Redis to return.
        const client = new Redis(this.url, {
            lazyConnect: true,
            maxRetriesPerRequest: 1,
            commandTimeout: 5000,
        }).on("error", logError);
        try {
            await client.connect();
        } catch (error) {
            // shutdown() does not run after a bootstrap() that failed.
            client.disconnect();
            throw error;
        }
        const queue = new Queue("email", { connection: client });
        // The worker opens and closes its own connections, without limits:
        // it waits for the next job, and for Redis.
        const worker = new Worker<EmailJobDTO>(
            "email",
            (job) => this.mailer.send(job.data),
            { connection: { url: this.url, maxRetriesPerRequest: null } },
        );
        queue.on("error", logError);
        worker.on("error", logError);
        worker.on("failed", (job, error) => logFailure(job?.id, error));
        this.redis = { client, queue, worker };
        console.info("Email jobs run through Redis");
    }

    /** Returns the id of the job. */
    async enqueueEmail(payload: EmailJobDTO): Promise<string> {
        if (this.redis) {
            const job = await this.redis.queue.add("send-email", payload, {
                attempts: 3,
                backoff: { type: "exponential", delay: 1000 },
                // Without these, Redis keeps every job and its address.
                removeOnComplete: true,
                removeOnFail: 1000,
            });
            return job.id!;
        }
        const id = randomUUID();
        this.jobs = this.jobs
            .then(() => this.mailer.send(payload))
            .catch((error) => logFailure(id, error));
        return id;
    }

    /** Waits for the running job (in memory, for all jobs), then closes the connections. */
    async shutdown(): Promise<void> {
        await this.jobs;
        await this.redis?.worker.close();
        await this.redis?.queue.close();
        await this.redis?.client.quit();
    }
}
