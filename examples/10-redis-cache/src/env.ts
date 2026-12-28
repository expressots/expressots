import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

// A wrong variable stops the start (EXP4008); an empty one counts as not set.
export const env = defineEnv(
    z.object({
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        // Without it, the cache is kept in memory.
        REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
