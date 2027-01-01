import { bankName } from '../banks.ts';
import type { Judgement } from './judge-theft.ts';
import type { Holder } from './money-trail.ts';

/** From here on, the AI counts as sure, and an officer does not have to look again. */
const CLEARLY_SURE = 85;

/** What we could not know, for the officer who reviews the case. The AI often forgets to say this, so code adds what is certain. */
export function findDoubts(judgement: Pick<Judgement, 'unsureAbout' | 'accounts'>, holders: Holder[], statement: string | null): string[] {
  const doubts = [...judgement.unsureAbout];
  if (statement === null) doubts.push('The caller did not say how it happened');
  for (const { accountId, record: { account } } of holders) {
    if (account.view === 'LIMITED') doubts.push(`${bankName(account.bank)} shares only basic facts, so we could not check the history of ${accountId}`);
    const judged = judgement.accounts.find((one) => one.accountId === accountId);
    if (judged?.role === 'HOLDS_STOLEN_MONEY' && judged.confidence < CLEARLY_SURE) {
      doubts.push(`The AI was only ${judged.confidence}% sure that ${accountId} holds stolen money`);
    }
  }
  return doubts;
}
