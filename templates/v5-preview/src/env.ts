import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

// What the application needs from its environment. A missing or wrong
// variable stops the start (EXP4008); an empty one counts as missing.
export const env = defineEnv(
    z
        .object({
            PORT: z.coerce.number().int().min(1).max(65535).default(3000),
            // The demo's Bearer tokens (src/auth/token.authenticator.ts), at
            // least 32 random bytes each: openssl rand -hex 32
            ADMIN_TOKEN: z.string().min(32),
            MEMBER_TOKEN: z.string().min(32),
        })
        // Two callers, two tokens.
        .refine((all) => all.ADMIN_TOKEN !== all.MEMBER_TOKEN, {
            path: ["MEMBER_TOKEN"],
        }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
