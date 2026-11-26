import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCountdown,
  formatDuration,
  formatPairingCode,
  formatRate,
} from './format.js';

describe('format helpers', () => {
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
    expect(formatBytes(250 * 1024 ** 2)).toBe('250 MB');
    expect(formatBytes(-1)).toBe('—');
  });

  it('formats rates and durations', () => {
    expect(formatRate(2 * 1024 * 1024)).toBe('2.0 MB/s');
    expect(formatRate(0)).toBe('—');
    expect(formatDuration(5)).toBe('5s');
    expect(formatDuration(185)).toBe('3m 05s');
    expect(formatDuration(3720)).toBe('1h 02m');
  });

  it('formats countdowns', () => {
    expect(formatCountdown(899_100)).toBe('15:00');
    expect(formatCountdown(61_000)).toBe('1:01');
    expect(formatCountdown(3_723_000)).toBe('1:02:03');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('formats pairing codes', () => {
    expect(formatPairingCode('k7pxm2qd')).toBe('K7PX-M2QD');
  });
});
