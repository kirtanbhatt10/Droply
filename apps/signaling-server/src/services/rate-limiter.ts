/**
 * In-memory token-bucket rate limiter.
 *
 * Each key (an IP, a socket id, …) owns a bucket of `capacity` tokens that
 * refills continuously at `refillPerSecond`. Buckets that are full are
 * dropped by `prune()` so memory stays proportional to active clients.
 *
 * For multi-instance deployments this should move to a shared store (e.g.
 * Redis); see docs/deployment.md.
 */
export interface RateLimiterOptions {
  capacity: number;
  refillPerSecond: number;
  now?: () => number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Milliseconds until one token is available again (0 when allowed). */
  retryAfterMs: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly capacity: number;
  private readonly refillPerMs: number;
  private readonly now: () => number;

  constructor(options: RateLimiterOptions) {
    if (options.capacity <= 0 || options.refillPerSecond <= 0) {
      throw new RangeError('capacity and refillPerSecond must be positive');
    }
    this.capacity = options.capacity;
    this.refillPerMs = options.refillPerSecond / 1000;
    this.now = options.now ?? Date.now;
  }

  /** Attempts to consume `cost` tokens for `key`. */
  consume(key: string, cost = 1): RateLimitResult {
    const bucket = this.refill(key);
    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return { allowed: true, retryAfterMs: 0 };
    }
    const missing = cost - bucket.tokens;
    return { allowed: false, retryAfterMs: Math.ceil(missing / this.refillPerMs) };
  }

  /** True when `key` currently has at least `cost` tokens, without consuming. */
  peek(key: string, cost = 1): boolean {
    return this.refill(key).tokens >= cost;
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  /** Drops buckets that have fully refilled. Call periodically. */
  prune(): void {
    for (const [key] of this.buckets) {
      if (this.refill(key).tokens >= this.capacity) this.buckets.delete(key);
    }
  }

  get size(): number {
    return this.buckets.size;
  }

  private refill(key: string): Bucket {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.capacity, updatedAt: now };
      this.buckets.set(key, bucket);
      return bucket;
    }
    const elapsed = Math.max(0, now - bucket.updatedAt);
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs);
    bucket.updatedAt = now;
    return bucket;
  }
}

/** The limiter set used by the signaling layer. */
export interface Limiters {
  /** Every event from one socket (signaling bursts included). */
  socketEvents: RateLimiter;
  /** Room creation per IP. */
  roomCreate: RateLimiter;
  /** Preview / join attempts per IP. */
  joinAttempts: RateLimiter;
  /** Failed credential checks per IP — the anti-enumeration brake. */
  authFailures: RateLimiter;
}

export function createLimiters(now: () => number = Date.now): Limiters {
  return {
    socketEvents: new RateLimiter({ capacity: 200, refillPerSecond: 50, now }),
    roomCreate: new RateLimiter({ capacity: 10, refillPerSecond: 10 / 60, now }),
    joinAttempts: new RateLimiter({ capacity: 30, refillPerSecond: 30 / 60, now }),
    authFailures: new RateLimiter({ capacity: 10, refillPerSecond: 10 / 300, now }),
  };
}
