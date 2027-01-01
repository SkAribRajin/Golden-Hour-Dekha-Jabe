const MINUTE = 60_000;

/** Converts between the city's clock and real time. */
export class CityClock {
  private readonly cityStart: number;
  private readonly realStart: number;
  private readonly realMsPerMinute: number;
  readonly endsAt: Date;

  constructor(cityTime: string, endsAt: string, secondsPerMinute: number, realNow = Date.now()) {
    this.cityStart = Date.parse(cityTime);
    this.realStart = realNow;
    this.realMsPerMinute = secondsPerMinute * 1000;
    this.endsAt = new Date(endsAt);
  }

  now(realNow = Date.now()): Date {
    return new Date(this.cityStart + ((realNow - this.realStart) / this.realMsPerMinute) * MINUTE);
  }

  minutesLeft(): number {
    return this.minutesUntil(this.endsAt);
  }

  minutesUntil(cityTime: Date): number {
    return (cityTime.getTime() - this.now().getTime()) / MINUTE;
  }

  realMs(cityMinutes: number): number {
    return Math.max(0, cityMinutes * this.realMsPerMinute);
  }

  /** Such as "23:30", in Dhaka. */
  timeOfDay(): string {
    return this.now().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' });
  }
}
