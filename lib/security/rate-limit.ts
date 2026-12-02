export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(
    key: string,
    limit: number,
    windowMs: number
  ): Promise<RateLimitResult> | RateLimitResult;
  reset(key: string): Promise<void> | void;
}

export class SlidingWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options?: { maxEntries?: number; now?: () => number }) {
    this.maxEntries = options?.maxEntries ?? 10_000;
    this.now = options?.now ?? (() => Date.now());
  }

  private evictIfNeeded(): void {
    if (this.buckets.size < this.maxEntries) {
      return;
    }
    const oldestKey = this.buckets.keys().next().value;
    if (typeof oldestKey === "string") {
      this.buckets.delete(oldestKey);
    }
  }

  consume(key: string, limit: number, windowMs: number): RateLimitResult {
    const currentTime = this.now();
    const cutoff = currentTime - windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      const oldestActive = active[0] ?? currentTime;
      const retryAfterMs = Math.max(1000, oldestActive + windowMs - currentTime);
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        limit,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    if (existing.length === 0) {
      this.evictIfNeeded();
    }

    active.push(currentTime);
    this.buckets.set(key, active);

    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      limit,
      retryAfterSeconds: 0,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

const globalForRateLimiter = globalThis as unknown as {
  upnotifyAuthRateLimiter?: SlidingWindowRateLimiter;
};

export function getSharedAuthRateLimiter(): SlidingWindowRateLimiter {
  if (!globalForRateLimiter.upnotifyAuthRateLimiter) {
    globalForRateLimiter.upnotifyAuthRateLimiter =
      new SlidingWindowRateLimiter();
  }
  return globalForRateLimiter.upnotifyAuthRateLimiter;
}
