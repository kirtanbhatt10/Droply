import { describe, expect, it, vi } from 'vitest';
import { SpeedMeter, throttle } from './progress.js';

describe('SpeedMeter', () => {
  it('computes rate over the window and withholds ETA until stable', () => {
    let t = 0;
    const meter = new SpeedMeter(3000, () => t);
    meter.record(0);
    expect(meter.bytesPerSecond).toBe(0);
    t = 500;
    meter.record(500_000);
    expect(meter.bytesPerSecond).toBe(1_000_000);
    expect(meter.etaSeconds(1_000_000)).toBeNull();
    t = 1000;
    meter.record(1_000_000);
    expect(meter.etaSeconds(2_000_000)).toBe(2);
    expect(meter.etaSeconds(0)).toBe(0);
  });

  it('drops old samples so the rate reacts to changes', () => {
    let t = 0;
    const meter = new SpeedMeter(1000, () => t);
    for (let i = 0; i <= 10; i++) {
      t = i * 500;
      meter.record(i < 5 ? i * 1_000_000 : 4_000_000 + (i - 4) * 100_000);
    }
    expect(meter.bytesPerSecond).toBeLessThan(500_000);
  });
});

describe('throttle', () => {
  it('delivers the latest call at most once per interval', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const t = throttle(fn, 100);
    t(1);
    t(2);
    t(3);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenLastCalledWith(1);
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith(3);
    t(4);
    t.flush();
    expect(fn).toHaveBeenLastCalledWith(4);
    t(5);
    t.cancel();
    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalledWith(5);
    vi.useRealTimers();
  });
});
