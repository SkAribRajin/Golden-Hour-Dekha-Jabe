import { CASH, type AccountTransfer, type Transfer } from '../city/records.ts';
import type { AccountRecord, BankRecords } from './bank-records.ts';

/** An outgoing payment smaller than this share of the stolen money is treated as everyday spending. */
const SMALL_SHARE = 0.1;
const MAX_ACCOUNTS = 12;

/** Stolen money moving from one place to the next. `to` is CASH when it was taken out. */
export interface Movement {
  ref: string;
  from: string;
  to: string;
  at: string;
  amount: number;
}

/** An account the stolen money reached. */
export interface Holder {
  accountId: string;
  record: AccountRecord;
  /** Stolen money that came in. */
  received: number;
  /** Stolen money that should still be in the account. */
  stillThere: number;
  arrivals: Movement[];
  departures: Movement[];
}

export interface MoneyTrail {
  movements: Movement[];
  holders: Holder[];
  cashedOut: number;
}

/**
 * Follows stolen transfers from account to account, using only transfers that have already happened.
 * `frozen` is the stolen money we hold in each account. It can't have left, so later payments were made with other money.
 */
export async function followMoney(stolen: Transfer[], records: BankRecords, frozen = new Map<string, number>()): Promise<MoneyTrail> {
  const queue: Movement[] = stolen.map((transfer) => ({
    ref: transfer.ref, from: transfer.from_account, to: transfer.to_account, at: transfer.at, amount: transfer.amount,
  }));
  const trail: MoneyTrail = { movements: [], holders: [], cashedOut: 0 };
  const counted = new Map<string, number>();
  const held = new Map(frozen);

  while (queue.length > 0) {
    queue.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const arrival = queue.shift()!;
    trail.movements.push(arrival);
    if (arrival.to === CASH) {
      trail.cashedOut += arrival.amount;
      continue;
    }
    const holder = await findHolder(trail, arrival.to, records);
    if (!holder) continue;
    holder.received += arrival.amount;
    holder.arrivals.push(arrival);
    queue.push(...(await departuresAfter(arrival, holder, { counted, held }, records)));
  }
  for (const holder of trail.holders) capByBalance(holder);
  return trail;
}

async function findHolder(trail: MoneyTrail, accountId: string, records: BankRecords): Promise<Holder | null> {
  const known = trail.holders.find((holder) => holder.accountId === accountId);
  if (known || trail.holders.length >= MAX_ACCOUNTS) return known ?? null;
  const record = await records.account(accountId);
  if (!record) return null;
  const holder: Holder = { accountId, record, received: 0, stillThere: 0, arrivals: [], departures: [] };
  trail.holders.push(holder);
  return holder;
}

/** Matches later payments out of the account to this arrival, oldest first, until all of it is explained. */
async function departuresAfter(
  arrival: Movement, holder: Holder, { counted, held }: { counted: Map<string, number>; held: Map<string, number> }, records: BankRecords,
): Promise<Movement[]> {
  const departures: Movement[] = [];
  const stays = Math.min(held.get(holder.accountId) ?? 0, arrival.amount);
  held.set(holder.accountId, (held.get(holder.accountId) ?? 0) - stays);
  let remaining = arrival.amount - stays;
  const { account } = holder.record;
  const later = holder.record.transfers.filter((transfer) => transfer.dir === 'OUT' && Date.parse(transfer.at) >= Date.parse(arrival.at)).reverse();
  const small = arrival.amount * SMALL_SHARE;
  const follow = async (transfer: AccountTransfer, most: number) => {
    const amount = Math.min(transfer.amount - (counted.get(transfer.ref) ?? 0), most);
    if (amount <= 0) return;
    counted.set(transfer.ref, (counted.get(transfer.ref) ?? 0) + amount);
    remaining -= amount;
    departures.push({ ref: transfer.ref, from: holder.accountId, to: await otherSide(transfer, records), at: transfer.at, amount });
  };
  for (const transfer of later.filter(({ amount }) => amount >= small)) await follow(transfer, remaining);
  // Small payments count only when the balance proves that a real part of the money left that way.
  const missing = () => (account.view === 'FULL' ? remaining - account.balance : 0);
  if (missing() >= small) for (const transfer of later.filter(({ amount }) => amount < small)) await follow(transfer, missing());
  holder.stillThere += stays + remaining;
  holder.departures.push(...departures);
  return departures;
}

/** A bank that isn't connected hides the other account in its lists, so look up the transfer itself. */
async function otherSide(transfer: AccountTransfer, records: BankRecords): Promise<string> {
  if (transfer.other_bank === CASH) return CASH;
  return transfer.other ?? (await records.transfer(transfer.ref))?.to_account ?? `UNKNOWN-${transfer.other_bank}`;
}

function capByBalance(holder: Holder): void {
  const { account } = holder.record;
  if (account.view === 'FULL') holder.stillThere = Math.min(holder.stillThere, account.balance);
}
