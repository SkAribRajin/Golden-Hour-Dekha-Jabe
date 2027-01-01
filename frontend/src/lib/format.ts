const DHAKA = { timeZone: 'Asia/Dhaka' } as const;
const clock = new Intl.DateTimeFormat('en-GB', { ...DHAKA, hour: '2-digit', minute: '2-digit' });
const dayAndClock = new Intl.DateTimeFormat('en-GB', { ...DHAKA, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-GB', { ...DHAKA, day: 'numeric', month: 'short', year: 'numeric' });

export function time(iso: string | null): string {
  return iso ? clock.format(new Date(iso)) : 'not known';
}

export function dateTime(iso: string | null): string {
  return iso ? dayAndClock.format(new Date(iso)) : 'not known';
}

export function date(iso: string): string {
  return day.format(new Date(iso));
}

export function minutesBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
}

export function taka(amount: number): string {
  return `${amount.toLocaleString('en-US')} Tk`;
}

/** A case costs a fraction of a cent, so small amounts need more decimals. */
export function dollars(amount: number): string {
  return `$${amount.toFixed(amount > 0 && amount < 1 ? 4 : 2)}`;
}

export function count(amount: number, one: string, many = `${one}s`): string {
  return `${amount.toLocaleString('en-US')} ${amount === 1 ? one : many}`;
}
