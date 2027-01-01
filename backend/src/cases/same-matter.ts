import type { CustomerMessage } from '../city/types.ts';
import type { Reading } from '../investigation/read-message.ts';

export interface EarlierReport {
  caseId: number;
  victim: { id: string; name: string };
  /** Total of the payments reported in that case. */
  stolen: number;
}

/**
 * A relative often writes about a theft the victim already reported. The AI can miss that, so code checks too:
 * the message names the victim of an earlier report, and gives the same amount.
 */
export function findSameMatter(message: CustomerMessage, reading: Reading, earlier: EarlierReport[]): number | null {
  if (reading.request !== 'REPORT_THEFT' || reading.reportedPayments.length > 0 || reading.claimedAmount === null) return null;
  const text = plain(message.text);
  const same = earlier.filter(({ victim, stolen }) =>
    victim.id !== message.customer.id && stolen === reading.claimedAmount && text.includes(plain(victim.name)));
  return same.length === 1 ? same[0]!.caseId : null;
}

function plain(text: string): string {
  return ` ${text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
}
