/** Wakes everyone who is waiting for news in a run. Each then checks whether the news was for them. */
export class Signal {
  private waiting = new Set<() => void>();

  notify(): void {
    const wake = this.waiting;
    this.waiting = new Set();
    for (const resume of wake) resume();
  }

  /** Resolves at the next news, or after the time limit. */
  wait(limitMs: number): Promise<void> {
    return new Promise((resolve) => {
      const resume = () => {
        clearTimeout(timer);
        this.waiting.delete(resume);
        resolve();
      };
      const timer = setTimeout(resume, limitMs);
      this.waiting.add(resume);
    });
  }
}
