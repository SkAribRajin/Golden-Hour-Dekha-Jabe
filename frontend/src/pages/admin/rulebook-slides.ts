import type { FreezeRuleView, RulebookEntry } from '../../../../backend/src/portal/shapes.ts';
import { taka } from '../../lib/format.ts';

export type Scene =
  | { name: 'proof'; items: string[] }
  | { name: 'limit'; amount: number; above: string }
  | { name: 'split'; amount: number }
  | { name: 'once' }
  | { name: 'clock'; words: string }
  | { name: 'night'; from: string; to: string }
  | { name: 'release'; items: string[] };

export interface Slide { id: string; title: string; rule: string; weDo: string; youDo: string; document: string; quote: string | null; scene: Scene }

const PROOF: Record<string, string> = {
  TRACE: 'Trace of the money', ACCOUNT_CHECK: 'Check of the account', CALLER_STATEMENT: 'Caller\'s statement', POLICE_REPORT: 'Police report (GD copy)',
};

/** One slide for each rule on a bank's card, so a changed document changes the slides without new code. */
export function slidesOf(card: NonNullable<RulebookEntry['card']>): Slide[] {
  const hasTemporary = card.freezeRules.some((rule) => rule.kind === 'TEMPORARY');
  return [...card.freezeRules.flatMap((rule) => freezeSlides(rule, hasTemporary)), {
    id: 'release', title: 'Giving money back', document: card.releaseBasis, quote: null, scene: { name: 'release', items: namesOf(card.releaseProof) },
    rule: `The bank lifts a freeze after it gets: ${listOf(card.releaseProof)}.`,
    weDo: 'Clio compares the customer\'s story with the records. The money is released only if they agree.',
    youDo: 'If a customer says the refusal is wrong, open the case and read why. Ask them to bring proof of where the money came from to their bank.',
  }];
}

function freezeSlides(rule: FreezeRuleView, hasTemporary: boolean): Slide[] {
  const isTemporary = rule.kind === 'TEMPORARY';
  const slide = (name: string, parts: Omit<Slide, 'id' | 'document' | 'quote'>, words: RegExp): Slide =>
    ({ id: `${rule.kind}-${name}`, document: rule.basis, quote: rule.quotes.find((quote) => words.test(quote) && /above|larger|limit|সীমা/i.test(quote)) ?? rule.quotes.find((quote) => words.test(quote)) ?? null, ...parts });
  const amountIn = (amount: number) => new RegExp(amount.toLocaleString('en-US'));
  const slides: (Slide | false)[] = [
    slide('proof', {
      title: isTemporary ? 'A temporary freeze' : 'A permanent freeze', scene: { name: 'proof', items: namesOf(rule.proof) },
      rule: `Every request needs: ${listOf(rule.proof)}.`,
      weDo: `The system collects this first, then asks for the freeze and names ${rule.basis}.`,
      youDo: 'If the bank refused a freeze, open the case. The step shows which proof was sent and why the bank said no.',
    }, /trace/i),
    rule.lastsMinutes !== null && slide('time', {
      title: 'It runs out', scene: { name: 'clock', words: `${rule.lastsMinutes} min` },
      rule: `A temporary freeze lasts ${rule.lastsMinutes} minutes, then the money is free again.`,
      weDo: 'The system renews it in time, and makes it permanent as soon as the bank\'s rules allow.',
      youDo: 'Look for "Urgent: ends soon" on the Cases page. If it does run out, call the bank at once.',
    }, /minutes/i),
    rule.policeReportAbove !== null && slide('police', {
      title: 'Large amounts need the police', scene: { name: 'limit', amount: rule.policeReportAbove, above: 'Police report' },
      rule: `Above ${taka(rule.policeReportAbove)}, the request also needs a police report.`,
      weDo: `The system asks the customer for the report${hasTemporary ? ', and holds the money with a temporary freeze until it comes' : ''}.`,
      youDo: 'If the report does not come, ask the customer\'s bank to help them get a GD copy.',
    }, amountIn(rule.policeReportAbove)),
    rule.confirmPoliceReportAbove !== null && slide('confirm', {
      title: 'Making it permanent', scene: { name: 'limit', amount: rule.confirmPoliceReportAbove, above: 'Police report' },
      rule: `Above ${taka(rule.confirmPoliceReportAbove)}, a temporary freeze becomes permanent only with a police report.`,
      weDo: 'The system reads the report, compares it with the payment, and confirms the freeze.',
      youDo: 'If the report does not match, the case says what is different. The customer must correct it with the police.',
    }, amountIn(rule.confirmPoliceReportAbove)),
    rule.approvalAbove !== null && slide('approval', {
      title: 'Large amounts need approval', scene: { name: 'limit', amount: rule.approvalAbove, above: 'Approval' },
      rule: `Above ${taka(rule.approvalAbove)}, the bank must approve before the request is sent.`,
      weDo: 'The system asks the bank for approval by itself, then sends the freeze with it.',
      youDo: 'If the approval was refused, call the bank\'s duty manager. The case shows the reason.',
    }, amountIn(rule.approvalAbove)),
    rule.maxPerRequest !== null && slide('most', {
      title: 'A limit for each request', scene: { name: 'split', amount: rule.maxPerRequest },
      rule: `One request may freeze up to ${taka(rule.maxPerRequest)}.`,
      weDo: 'The system splits a larger amount into several requests.',
      youDo: 'Several freezes on one account are normal here. Add them up before you think that money is missing.',
    }, amountIn(rule.maxPerRequest)),
    rule.oneRequestPerAccount && slide('once', {
      title: 'Only one try', scene: { name: 'once' },
      rule: 'Each account gets one freeze request in a case. The bank refuses a second one.',
      weDo: 'The system asks for the whole amount in that one request.',
      youDo: 'If more money must be held later, contact the bank. A second request from us will not help.',
    }, /second|one (freeze )?request/i),
    rule.nightChannel !== null && slide('night', {
      title: 'The night desk', scene: { name: 'night', ...rule.nightChannel },
      rule: `From ${rule.nightChannel.from} to ${rule.nightChannel.to}, requests must go to the night desk.`,
      weDo: 'The system looks at the city\'s clock and chooses the night desk by itself.',
      youDo: 'If a night request was cancelled, check that its step says "through the night desk".',
    }, /night|রাত/i),
  ];
  return slides.filter((one) => one !== false);
}

function namesOf(proof: string[]): string[] {
  return proof.map((code) => PROOF[code] ?? code);
}

function listOf(proof: string[]): string {
  return proof.length ? namesOf(proof).map((name) => name[0]!.toLowerCase() + name.slice(1)).join(' and ') : 'no extra proof';
}
