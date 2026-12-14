export type RateLimiterOptions = {
  /** How many requests a key may make in one window. */
  limit: number;
  windowMs: number;
  /**
   * The most keys to remember. When there are more, the oldest key is forgotten, so
   * memory use stays bounded. Default 10 000.
   */
  maxKeys?: number;
  /** Only used by tests. */
  now?: () => number;
};

/**
 * Counts requests per key in fixed time windows, in the memory of this pod. With
 * several pods, a key can make `limit` requests per window on each pod.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(options: RateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxKeys = options.maxKeys ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  /**
   * Counts one request for `key`. Returns `undefined` when the request is allowed,
   * or the number of seconds until the key may try again.
   */
  take(key: string): number | undefined {
    const now = this.now();
    const window = this.windows.get(key);
    if (window && window.resetAt > now) {
      if (window.count >= this.limit) return Math.ceil((window.resetAt - now) / 1000);
      window.count++;
      return undefined;
    }
    // Delete first, so the key moves to the end of the insertion order.
    this.windows.delete(key);
    if (this.windows.size >= this.maxKeys) this.forgetOldest(now);
    this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
    return undefined;
  }

  clear(): void {
    this.windows.clear();
  }

  /** Deletes the windows that have run out, or the oldest one if none have. */
  private forgetOldest(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
    if (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest !== undefined) this.windows.delete(oldest);
    }
  }
}
