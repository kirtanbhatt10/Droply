import { describe, expect, it } from 'vitest';
import { FakeClock } from '../test-helpers.js';
import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter', () => {
  it('allows bursts up to capacity and then refuses', () => {
    const clock = new FakeClock();
    const limiter = new RateLimiter({ capacity: 3, refillPerSecond: 1, now: clock.now });
    expect([1, 2, 3].map(() => limiter.consume('ip').allowed)).toEqual([true, true, true]);
    const denied = limiter.consume('ip');
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBe(1000);
  });

  it('refills over time and isolates keys', () => {
    const clock = new FakeClock();
    const limiter = new RateLimiter({ capacity: 2, refillPerSecond: 2, now: clock.now });
    limiter.consume('a');
    limiter.consume('a');
    expect(limiter.consume('a').allowed).toBe(false);
    expect(limiter.consume('b').allowed).toBe(true);
    clock.advance(500);
    expect(limiter.consume('a').allowed).toBe(true);
    expect(limiter.consume('a').allowed).toBe(false);
  });

  it('peeks without consuming and prunes idle buckets', () => {
    const clock = new FakeClock();
    const limiter = new RateLimiter({ capacity: 1, refillPerSecond: 1, now: clock.now });
    expect(limiter.peek('a')).toBe(true);
    expect(limiter.peek('a')).toBe(true);
    limiter.consume('a');
    expect(limiter.peek('a')).toBe(false);
    clock.advance(5000);
    limiter.prune();
    expect(limiter.size).toBe(0);
  });

  it('rejects invalid configuration', () => {
    expect(() => new RateLimiter({ capacity: 0, refillPerSecond: 1 })).toThrow(RangeError);
  });
});
