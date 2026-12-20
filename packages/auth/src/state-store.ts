/**
 * Process-wide store for pending OAuth authorization requests.
 *
 * Login and callback are separate HTTP requests and, in ExpressoTS,
 * `@provide` defaults to request scope, so instances are recreated per
 * request. State therefore lives in a module-level store shared by all
 * instances, keyed by the OAuth `state` nonce. Entries expire after ten
 * minutes and are consumed exactly once (single-use), which prevents
 * replay of callback URLs.
 */
export interface PendingAuthorization {
  state: string;
  codeVerifier: string;
  createdAt: number;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000;

export class AuthorizationStateStore {
  private readonly entries = new Map<string, PendingAuthorization>();

  constructor(private readonly ttlMs: number = DEFAULT_TTL_MS) {}

  save(entry: PendingAuthorization): void {
    this.sweep();
    this.entries.set(entry.state, entry);
  }

  /** Return the entry for `state` and delete it. Returns undefined if missing or expired. */
  consume(state: string): PendingAuthorization | undefined {
    this.sweep();
    const entry = this.entries.get(state);
    if (!entry) {
      return undefined;
    }
    this.entries.delete(state);
    return entry;
  }

  get size(): number {
    return this.entries.size;
  }

  private sweep(): void {
    const cutoff = Date.now() - this.ttlMs;
    for (const [key, entry] of this.entries) {
      if (entry.createdAt < cutoff) {
        this.entries.delete(key);
      }
    }
  }
}

export const sharedStateStore = new AuthorizationStateStore();
