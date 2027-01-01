import type { FreezeRule, Proof } from '../documents/rule-cards.ts';

export interface FreezePlan {
  rule: FreezeRule;
  /** What to ask for in this request. The rest needs another request. */
  amount: number;
  missing: Proof[];
  needsApproval: boolean;
  channel: 'NIGHT' | undefined;
}

/**
 * Chooses how to ask one bank for a freeze, from its rule card and the proof we have now.
 * A permanent freeze is best. A temporary one holds the money while proof is on its way.
 * We never split an amount to stay below a proof limit: that would trick the bank.
 */
export function planFreeze(rules: FreezeRule[], amount: number, proof: ReadonlySet<Proof>, timeOfDay: string): FreezePlan {
  const plans = rules.map((rule): FreezePlan => {
    const requested = Math.min(amount, rule.maxPerRequest ?? amount);
    const needed: Proof[] = [...rule.proof];
    if (rule.policeReportAbove !== null && amount > rule.policeReportAbove) needed.push('POLICE_REPORT');
    return {
      rule,
      amount: requested,
      missing: [...new Set(needed)].filter((item) => !proof.has(item)),
      needsApproval: rule.approvalAbove !== null && requested > rule.approvalAbove,
      channel: rule.nightChannel && isBetween(timeOfDay, rule.nightChannel.from, rule.nightChannel.to) ? 'NIGHT' : undefined,
    };
  });
  return plans.sort((a, b) => effort(a) - effort(b))[0]!;
}

/** A police report can take all night, so any other way is tried first. */
function effort({ rule, missing }: FreezePlan): number {
  return (missing.includes('POLICE_REPORT') ? 100 : 0) + missing.length * 10 + (rule.kind === 'TEMPORARY' ? 1 : 0);
}

function isBetween(time: string, from: string, to: string): boolean {
  return from <= to ? time >= from && time < to : time >= from || time < to;
}
