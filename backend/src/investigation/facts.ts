import { CASH, type AccountTransfer } from '../city/records.ts';
import type { AccountRecord } from './bank-records.ts';
import type { Holder, MoneyTrail } from './money-trail.ts';

/** One thing the bank records prove. The AI must cite these ids for every decision. */
export interface Fact {
  id: string;
  about: string;
  text: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Strangers often send each other small amounts, so only larger payments say something. */
const LARGE_PAYMENT = 1_000;

/** Turns bank records into short, checkable facts. Signs of guilt and of innocence are both collected. */
export function collectFacts(
  trail: MoneyTrail, senders: Map<string, AccountRecord>, cityNow: Date, background: Omit<Fact, 'id'>[] = [],
): Fact[] {
  const facts: Fact[] = [];
  const add = (about: string, text: string | null) => {
    if (text) facts.push({ id: `F${facts.length + 1}`, about, text });
  };
  for (const [accountId, sender] of senders) {
    for (const arrival of trail.movements.filter((movement) => movement.from === accountId)) {
      add(accountId, describeReportedPayment(sender, arrival.ref));
    }
    add(accountId, describeSim(sender, cityNow));
  }
  for (const holder of trail.holders) {
    const { account, transfers } = holder.record;
    add(holder.accountId, describeAccount(holder, cityNow));
    add(holder.accountId, describeFlow(holder));
    add(holder.accountId, describeSpeed(holder));
    add(holder.accountId, describeThisMonth(holder.record));
    add(holder.accountId, describeStrangers(transfers, cityNow));
    add(holder.accountId, describeRegularPartners(transfers));
    add(holder.accountId, describeCashOuts(transfers, cityNow));
    add(holder.accountId, describeSim(holder.record, cityNow));
    if (account.view === 'FULL') {
      add(holder.accountId, describeSharedPhone(holder, trail));
    } else {
      add(holder.accountId, 'This bank is not connected, so the owner, balance and older transfers are hidden');
    }
  }
  for (const { about, text } of background) add(about, text);
  return facts;
}

/** Facts about one account whose owner wants frozen money back. */
export function collectReleaseFacts(
  record: AccountRecord, frozenPayments: AccountTransfer[], cityNow: Date, background: Omit<Fact, 'id'>[],
): Fact[] {
  const { account, transfers } = record;
  const texts = [
    `${account.type} account at ${account.bank}, opened ${account.opened}`,
    ...frozenPayments.map((payment) => describeReportedPayment(record, payment.ref)?.replaceAll('the sender', 'this account').replace('this receiver', 'this payer')),
    `Months before this one (in/out Tk): ${account.monthly.slice(1).map((m) => `${m.month} ${m.in}/${m.out}`).join(', ')}`,
    describeThisMonth(record), describeStrangers(transfers, cityNow), describeRegularPartners(transfers),
    describeCashOuts(transfers, cityNow), describeSim(record, cityNow), describeIncome(transfers, frozenPayments),
  ].filter((text): text is string => Boolean(text));
  return [...texts.map((text) => ({ about: account.account_id, text })), ...background].map((fact, index) => ({ id: `F${index + 1}`, ...fact }));
}

/** Earlier income shows whether the story, such as "my salary", was ever true for this account. */
function describeIncome(transfers: AccountTransfer[], frozen: AccountTransfer[]): string {
  const income = transfers.filter((t) => t.dir === 'IN' && t.amount >= LARGE_PAYMENT && !frozen.some((payment) => payment.ref === t.ref)).slice(0, 12);
  if (income.length === 0) return `No other payment of ${LARGE_PAYMENT} Tk or more has come in`;
  return `Other income of ${LARGE_PAYMENT} Tk or more: ${income.map((t) => `${t.at.slice(0, 10)} ${t.amount} Tk from ${t.other ?? t.other_bank}${t.memo ? ` "${t.memo}"` : ''}`).join('; ')}`;
}

function describeReportedPayment(sender: AccountRecord, ref: string): string | null {
  const payment = sender.transfers.find((transfer) => transfer.ref === ref);
  if (!payment) return null;
  const earlier = sender.transfers.filter((t) => t.other && t.other === payment.other && Date.parse(t.at) < Date.parse(payment.at));
  const history = payment.dealt_before !== undefined
    ? (payment.dealt_before ? 'they had dealt before' : 'they had never dealt before')
    : earlier.length === 0
      ? 'the sender had never dealt with this receiver before'
      : `they had dealt ${earlier.length} times before: ${earlier.slice(0, 5).map((t) => `${t.dir} ${t.amount} Tk on ${t.at.slice(0, 10)}${t.memo ? ` "${t.memo}"` : ''}`).join(', ')}`;
  return `Payment ${ref}: ${payment.amount} Tk at ${payment.at.slice(0, 16)}, note "${payment.memo ?? ''}"; ${history}`;
}

function describeAccount({ record: { account } }: Holder, cityNow: Date): string {
  const months = Math.floor((cityNow.getTime() - Date.parse(account.opened)) / (30.4 * DAY));
  return `${account.type} account at ${account.bank}, open for ${months} months`;
}

function describeFlow(holder: Holder): string {
  const left = holder.departures.map((d) => `${d.amount} Tk to ${d.to} (${d.ref})`).join(', ') || 'none of it has left';
  return `Received ${holder.received} Tk of the reported money; onward: ${left}; ${holder.stillThere} Tk of it is still there`;
}

function describeSpeed(holder: Holder): string | null {
  const first = holder.departures[0];
  const arrival = holder.arrivals[0];
  if (!first || !arrival) return null;
  return `The reported money began to leave ${Math.round((Date.parse(first.at) - Date.parse(arrival.at)) / 60_000)} minutes after it arrived`;
}

function describeThisMonth({ account: { monthly } }: AccountRecord): string | null {
  const [current, ...earlier] = monthly;
  if (!current || earlier.length === 0) return null;
  const usual = median(earlier.map((month) => month.in));
  return `${current.in} Tk came in this month; a usual month is ${usual} Tk in, and the busiest earlier one was ${Math.max(...earlier.map((m) => m.in))} Tk`;
}

/** Several first-time payers in one day is a known sign of an account used to collect stolen money. */
function describeStrangers(transfers: AccountTransfer[], cityNow: Date): string {
  const recent = transfers.filter((t) => t.dir === 'IN' && isRecent(t, cityNow, DAY) && t.amount >= LARGE_PAYMENT && t.other_bank !== CASH);
  const strangers = recent.filter((t) => t.dealt_before === false
    || (t.other && !transfers.some((old) => old.other === t.other && Date.parse(old.at) < Date.parse(t.at))));
  const total = strangers.reduce((sum, t) => sum + t.amount, 0);
  return `In the last 24 hours, ${strangers.length} first-time payers sent ${LARGE_PAYMENT} Tk or more each (${total} Tk in all)`;
}

/** Honest accounts pay the same suppliers, landlords or family again and again. */
function describeRegularPartners(transfers: AccountTransfer[]): string | null {
  const partners = new Map<string, { count: number; total: number; memos: Set<string> }>();
  for (const t of transfers) {
    if (!t.other || t.other === CASH || t.amount < LARGE_PAYMENT) continue;
    const partner = partners.get(t.other) ?? { count: 0, total: 0, memos: new Set<string>() };
    partner.count++;
    partner.total += t.amount;
    if (t.memo) partner.memos.add(t.memo);
    partners.set(t.other, partner);
  }
  const regular = [...partners].filter(([, p]) => p.count >= 2).sort((a, b) => b[1].total - a[1].total).slice(0, 4);
  if (transfers.every((t) => t.other === undefined)) return null;
  if (regular.length === 0) return `No partner has dealt with this account twice with ${LARGE_PAYMENT} Tk or more`;
  return `Regular partners: ${regular.map(([id, p]) => `${id} ${p.count} times, ${p.total} Tk${p.memos.size ? ` (${[...p.memos].slice(0, 3).join(', ')})` : ''}`).join('; ')}`;
}

function describeCashOuts(transfers: AccountTransfer[], cityNow: Date): string | null {
  const cash = transfers.filter((t) => t.dir === 'OUT' && t.other_bank === CASH && isRecent(t, cityNow, DAY));
  if (cash.length === 0) return null;
  return `${cash.length} cash withdrawals in the last 24 hours, ${cash.reduce((sum, t) => sum + t.amount, 0)} Tk in all`;
}

function describeSim({ account }: AccountRecord, cityNow: Date): string | null {
  if (account.view !== 'FULL' || !account.sim_changed) return null;
  const hours = Math.round((cityNow.getTime() - Date.parse(account.sim_changed)) / HOUR);
  return `The phone's SIM was changed ${hours} hours ago (alone, this proves nothing)`;
}

function describeSharedPhone(holder: Holder, trail: MoneyTrail): string | null {
  const { account } = holder.record;
  if (account.view !== 'FULL') return null;
  const same = trail.holders.filter(({ accountId, record }) =>
    accountId !== holder.accountId && record.account.view === 'FULL' && record.account.phone === account.phone);
  return same.length ? `Shares its registered phone with ${same.map((other) => other.accountId).join(', ')}, which also received this money` : null;
}

function isRecent(transfer: AccountTransfer, cityNow: Date, span: number): boolean {
  return cityNow.getTime() - Date.parse(transfer.at) <= span;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
