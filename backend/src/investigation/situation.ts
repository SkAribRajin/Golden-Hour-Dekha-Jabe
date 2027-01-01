import type { AccountRecord } from './bank-records.ts';

/** The few signs that make two cases alike. Used only to find officer corrections that may help. */
export interface Situation {
  request: 'REPORT_THEFT' | 'RELEASE_FREEZE';
  /** The type of the account that received the money. */
  accountType: string;
  dealtBefore: boolean;
  /** This month brought in more than double the busiest earlier month. */
  unusualMonth: boolean;
  moneyLeft: boolean;
}

const NEEDED_MATCHES = 2;

export function describeSituation(request: Situation['request'], receiver: AccountRecord, paymentRefs: string[], moneyLeft: boolean): Situation {
  const { account, transfers } = receiver;
  const payment = transfers.find((transfer) => paymentRefs.includes(transfer.ref));
  const dealtBefore = payment?.dealt_before
    ?? transfers.some((old) => payment?.other && old.other === payment.other && Date.parse(old.at) < Date.parse(payment.at));
  const [current, ...earlier] = account.monthly;
  return {
    request, accountType: account.type, dealtBefore: Boolean(dealtBefore), moneyLeft,
    unusualMonth: Boolean(current && earlier.length > 0 && current.in > 2 * Math.max(...earlier.map((month) => month.in))),
  };
}

/** Alike means: the same request, the same answer to "had they dealt before?", and two of the other three signs. Returns why, or null. */
export function whyAlike(a: Situation, b: Situation): string | null {
  if (a.request !== b.request || a.dealtBefore !== b.dealtBefore) return null;
  const same = [
    a.accountType === b.accountType ? `both accounts are ${a.accountType}` : null,
    a.unusualMonth === b.unusualMonth ? (a.unusualMonth ? 'both had a month far above their past' : 'both had a normal month') : null,
    a.moneyLeft === b.moneyLeft ? (a.moneyLeft ? 'the money moved on in both' : 'the money stayed in both') : null,
  ].filter((reason) => reason !== null);
  if (same.length < NEEDED_MATCHES) return null;
  return [a.dealtBefore ? 'the payer and the receiver had dealt before in both' : 'the payer was new in both', ...same].join(', ');
}
