/** Spaces requests evenly, because the city refuses more than 10 a second for each run. */
export class RateLimiter {
  private nextSlot = 0;
  private readonly gapMs: number;

  constructor(requestsPerSecond: number) {
    this.gapMs = 1000 / requestsPerSecond;
  }

  async wait(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot);
    this.nextSlot = slot + this.gapMs;
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  }
}
