import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

const Port = z.coerce.number().int().min(1).max(65535);

// A missing or wrong variable stops the start (EXP4008). The defaults reach
// the services of docker-compose.yml from this machine.
export const env = defineEnv(
    z.object({
        PORT: Port.default(3000),
        DB_HOST: z.string().default("localhost"),
        DB_PORT: Port.default(5432),
        DB_NAME: z.string().default("expressots"),
        DB_USER: z.string().default("postgres"),
        // openssl rand -hex 24
        DB_PASSWORD: z.string().min(16),
        REDIS_URL: z
            .url({ protocol: /^rediss?$/ })
            .default("redis://localhost:6379"),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
