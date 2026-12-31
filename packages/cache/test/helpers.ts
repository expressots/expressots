import {
  createApp,
  createModule,
  inject,
  provideSingleton,
} from "@expressots/core";
import {
  CACHE_OPTIONS,
  CacheProvider,
  type CacheOptions,
} from "../src/index.js";

/** Resolve through the application without starting it, so tests can exercise bootstrap. */
export function createCacheApp(options: CacheOptions = {}) {
  let cache!: CacheProvider;
  @provideSingleton()
  class Consumer {
    constructor() {
      cache = inject(CacheProvider);
    }
  }
  const app = createApp([
    createModule([Consumer, { provide: CACHE_OPTIONS, useValue: options }]),
  ]);
  return { app, cache };
}

export function createCache(options: CacheOptions = {}): CacheProvider {
  return createCacheApp(options).cache;
}
