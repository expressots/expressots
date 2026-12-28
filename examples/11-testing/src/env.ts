import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

// A missing or wrong variable stops the start (EXP4008).
export const env = defineEnv(
    z.object({
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        // openssl rand -hex 32
        API_TOKEN: z.string().min(32),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
