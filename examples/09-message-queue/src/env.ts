import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

export const env = defineEnv(
    z.object({
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        // Without it, jobs run in memory.
        REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
    }),
);

/** For classes: `inject(ENV)`. */
export const ENV = token<typeof env>("ENV");
