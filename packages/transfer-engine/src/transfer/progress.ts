/**
 * Transfer-rate estimator over a sliding time window.
 *
 * Progress shown in the UI is always derived from real byte counts. Speed is
 * computed over the last few seconds so it reacts to network changes without
 * jittering on every chunk; ETA is only reported once the estimate is stable.
 */
export class SpeedMeter {
  private samples: Array<{ t: number; bytes: number }> = [];

  constructor(
    private readonly windowMs = 3_000,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Records the cumulative byte count at the current time. */
  record(totalBytes: number): void {
    const t = this.now();
    this.samples.push({ t, bytes: totalBytes });
    const cutoff = t - this.windowMs;
    while (this.samples.length > 2 && this.samples[0]!.t < cutoff) this.samples.shift();
  }

  /** Bytes per second, or 0 when there is not enough data. */
  get bytesPerSecond(): number {
    if (this.samples.length < 2) return 0;
    const first = this.samples[0]!;
    const last = this.samples[this.samples.length - 1]!;
    const dt = last.t - first.t;
    if (dt < 250) return 0;
    return Math.max(0, ((last.bytes - first.bytes) * 1000) / dt);
  }

  /** Seconds remaining, or `null` while the rate is not yet reliable. */
  etaSeconds(remainingBytes: number): number | null {
    if (remainingBytes <= 0) return 0;
    if (this.samples.length < 2) return null;
    const span = this.samples[this.samples.length - 1]!.t - this.samples[0]!.t;
    const rate = this.bytesPerSecond;
    if (span < 1_000 || rate <= 0) return null;
    return remainingBytes / rate;
  }

  reset(): void {
    this.samples = [];
  }
}

/** Calls `fn` at most once per `intervalMs`, always delivering the latest call. */
export function throttle<A extends unknown[]>(fn: (...args: A) => void, intervalMs: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;

  const flush = () => {
    timer = null;
    if (!pending) return;
    last = Date.now();
    const args = pending;
    pending = null;
    fn(...args);
  };

  const throttled = (...args: A) => {
    pending = args;
    const wait = intervalMs - (Date.now() - last);
    if (wait <= 0) {
      if (timer) clearTimeout(timer);
      flush();
    } else if (!timer) {
      timer = setTimeout(flush, wait);
    }
  };
  throttled.flush = () => {
    if (timer) clearTimeout(timer);
    flush();
  };
  throttled.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };
  return throttled;
}
