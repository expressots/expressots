import { z } from "zod";

// The caller chooses key, value and lifetime, so each has a limit.
export const CacheParamsSchema = z.object({
    key: z.string().regex(/^[\w.:-]{1,100}$/),
});
export type CacheParamsDTO = z.infer<typeof CacheParamsSchema>;

export const SetCacheSchema = z.strictObject({
    value: z.string().max(10_000),
    // Five minutes when left out, a day at most: every entry ends.
    ttlSeconds: z.number().int().min(1).max(86_400).default(300),
});
export type SetCacheDTO = z.infer<typeof SetCacheSchema>;
