import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

const port = z.coerce.number().int().min(1).max(65535);

// A missing or wrong variable stops the start (EXP4008), and its value is not
// shown. An empty one counts as missing.
export const env = defineEnv(
    z.object({
        PORT: port.default(3000),
        DB_HOST: z.string().default("localhost"),
        DB_PORT: port.default(5433),
        DB_NAME: z.string().default("expressots"),
        DB_USER: z.string().default("postgres"),
        // A secret gets no default: openssl rand -hex 24
        DB_PASSWORD: z.string(),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
