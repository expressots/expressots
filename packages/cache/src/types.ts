/** Values are JSON data, copied on both write and read. */
export type CacheValue =
  | null
  | boolean
  | number
  | string
  | CacheValue[]
  | { [key: string]: CacheValue };

export interface CacheOptions {
  /** Defaults to memory. Supply "redis" to use the Redis URL. */
  driver?: "memory" | "redis";
  /** Redis endpoint with an optional database number, without query options. */
  url?: string;
  /** One notification per outage and recovery, after successful startup. */
  onRedisStatus?: (status: "disconnected" | "reconnected") => void;
  /** Redis key namespace. Defaults to "default". */
  namespace?: string;
  /** Expiry in milliseconds. Zero (the default) disables expiry. */
  defaultTtl?: number;
  /** Maximum memory entries. Defaults to 1000. */
  capacity?: number;
  /** Bounds Redis connection and command duration. Defaults to 2000 ms. */
  timeoutMs?: number;
}
