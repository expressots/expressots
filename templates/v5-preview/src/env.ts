import { defineEnv, token } from "@expressots/core/next";
import { z } from "zod";

// What the application needs from its environment. A missing or wrong
// variable stops the start (EXP4008); an empty one counts as missing.
export const env = defineEnv(
    z.object({
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
