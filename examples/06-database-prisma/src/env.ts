import { defineEnv, token } from "@expressots/core";
import { z } from "zod";

// A missing or wrong variable stops the start (EXP4008), and its value is not
// shown. An empty one counts as missing.
export const env = defineEnv(
    z.object({
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        // It holds the password, so it gets no default.
        DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    }),
);

/** For classes: `inject(ENV)`. A test replaces it with `mockProviders`. */
export const ENV = token<typeof env>("ENV");
