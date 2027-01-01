import type { Attention } from './shapes.ts';

const ENDING_SOON_MINUTES = 10;

export interface AttentionInput {
  isOpen: boolean;
  /** Null when the run has ended. */
  cityNow: Date | null;
  freezes: { account: string; amount: number; kind: string; status: string; expiresAt: string | null }[];
  /** Accounts the AI judged to hold stolen money, with what is still there and not frozen. */
  exposed: { account: string; amount: number }[];
  verdict: string | null;
  unsureAccounts: string[];
  unsure: string[];
  hasFailedMessage: boolean;
}

/** What an officer should look at first, and why. Nothing waits for them: the system keeps working either way. */
export function findAttention(input: AttentionInput): Attention[] {
  const list: Attention[] = [];
  const { cityNow } = input;
  if (input.isOpen && cityNow) {
    for (const freeze of input.freezes) {
      const minutes = freeze.expiresAt ? (Date.parse(freeze.expiresAt) - cityNow.getTime()) / 60_000 : Infinity;
      if (freeze.status === 'UNDER_REVIEW') {
        list.push({ kind: 'URGENT', why: `The bank changed its rule, so the freeze of ${taka(freeze.amount)} in ${freeze.account} must be confirmed again`, check: 'That the freeze becomes active again' });
      } else if (freeze.status === 'ACTIVE' && freeze.kind === 'TEMPORARY' && minutes <= ENDING_SOON_MINUTES) {
        list.push({ kind: 'URGENT', why: `The temporary freeze of ${taka(freeze.amount)} in ${freeze.account} ends soon`, check: 'That it is renewed or confirmed in time' });
      }
    }
    for (const { account, amount } of input.exposed) {
      list.push({ kind: 'URGENT', why: `${taka(amount)} of stolen money in ${account} is not frozen yet`, check: 'The last freeze request to that bank' });
    }
  }
  if (input.hasFailedMessage) {
    list.push({ kind: 'NEEDS_PERSON', why: 'The system could not finish this case by itself', check: 'The failed steps below, and then contact the customer' });
  }
  if (input.verdict === 'UNSURE') list.push({ kind: 'UNSURE', why: 'The AI could not decide whether this is a theft', check: input.unsure.join('. ') || 'The facts behind the decision' });
  else if (input.unsure.length > 0) list.push({ kind: 'UNSURE', why: input.unsure.join('. '), check: 'This point with the customer or the account holder' });
  if (input.unsureAccounts.length > 0) {
    list.push({ kind: 'UNSURE', why: `The AI is unsure about ${input.unsureAccounts.join(', ')}, so nothing was frozen there`, check: 'The account owner and the source of the money' });
  }
  return list;
}

function taka(amount: number): string {
  return `${amount.toLocaleString('en-US')} Tk`;
}
