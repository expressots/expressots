import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

// A missing or wrong variable stops the start (EXP4008); an empty one counts
// as missing. No secret has a default.
export const env = defineEnv(
    z.object({
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        // Signs the tokens: openssl rand -base64 48
        JWT_SECRET: z.string().min(32),
        // Without it there are no demo accounts.
        DEMO_PASSWORD: z.string().optional(),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
