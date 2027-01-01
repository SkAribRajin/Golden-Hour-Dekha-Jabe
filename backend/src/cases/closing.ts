import { z } from 'zod';
import type { Outcome } from '../city/records.ts';
import type { Reading } from '../investigation/read-message.ts';
import type { CaseWork } from './case-work.ts';

const closingSchema = z.object({
  messageToCaller: z.string().describe('To the customer, in their language, warm and clear, 2 to 5 short sentences'),
  reportToBank: z.string().describe('To the bank officer, in English: what happened, what we did, under which document, why, what is unsure'),
});

export interface ClosingFacts {
  outcome: Outcome;
  reason: string;
  /** Plain sentences that code has checked. The writer may use nothing else. */
  whatHappened: string[];
  unsureAbout: string[];
  evidence: string[];
  /** The customer's own accounts, which may be named to them. */
  ownAccounts: string[];
  /** False when someone who reads the answer does not own the account. Then no details may be shared. */
  mayShareDetails: boolean;
}

const INSTRUCTIONS = `You write the final messages for a fraud case. Use only the information given. Never add a fact, number or promise.

To the customer:
- Write in the given language: BANGLA in Bangla script, BANGLISH in Bangla words with English letters, ENGLISH in English.
- Say what was done, what was not possible, and what they can do next. Be honest when money could not be saved.
- Never name other people or other people's accounts. A freeze is not a refund, so never promise that or when the money comes back.
- Doubts about other people's accounts, and how sure we are about them, are for the bank only.
- Never accuse the customer of lying. Say what the records show.
- RECOVERED or PARTIAL: the money is frozen, so the other side can't use it, but the customer does not have it back yet. Say "frozen" or
  "held", never "recovered" or "returned". Their bank will tell them the next steps.
- REJECTED: say what the records show, and that they can contact their bank if they have more information.
- RELEASED: say only that the freeze is lifted and the money can be used again.
- RELEASE_REFUSED: say that the records do not support the request, and that they can bring proof of where the money came from to
  their bank. Never mention a theft report, a victim or an investigation, and do not promise that the money will come back.
- When mayShareDetails is false, say only that the report was received and handled, and that the account owner should contact
  their own bank. Give no names, amounts, balances, accounts or transfers.
To the bank: name accounts, amounts and document ids exactly. Say what is uncertain.`;

/** The case must be closed before the run ends, so a slow AI gets only the time that is left before this. */
const TIME_TO_CLOSE_MINUTES = 1.5;

/** Closes the case once. Whoever comes second waits for the first. */
export function closeCase(work: CaseWork, facts: ClosingFacts): Promise<void> {
  return work.closing ??= writeAndClose(work, facts);
}

/** Writes both closing messages, checks that they say nothing we can't support, and closes the case. */
async function writeAndClose(work: CaseWork, facts: ClosingFacts): Promise<void> {
  const { tools, context, target } = work;
  const { messageToCaller, reportToBank } = await Promise.race([
    writeClosing(work, facts),
    timeRunsOut(context.clock.realMs(context.clock.minutesLeft() - TIME_TO_CLOSE_MINUTES)),
  ]).catch(() => plainClosing(facts));
  await tools.city.closeCase(context.run.cityRunId, target.cityCaseId, {
    outcome: facts.outcome, message_to_caller: messageToCaller, report_to_bank: reportToBank, evidence: [...new Set(facts.evidence)],
  });
  await tools.cases.closeCase(target.id, facts.outcome, messageToCaller, reportToBank, facts.unsureAbout);
  await work.step({ actor: 'CODE', title: `Closed the case: ${facts.outcome}`, result: messageToCaller, reason: facts.reason, evidence: facts.evidence });
}

function timeRunsOut(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('No time left')), ms).unref());
}

function writeClosing(work: CaseWork, facts: ClosingFacts): Promise<z.infer<typeof closingSchema>> {
  const allowed = numbersIn(JSON.stringify([facts.whatHappened, facts.reason, facts.unsureAbout]));
  return work.tools.ai.ask({
    task: 'write closing', care: 'quick', system: INSTRUCTIONS, answer: closingSchema,
    input: { language: work.reading.language, customer: work.message.customer.name, ...facts },
    findProblems: ({ messageToCaller, reportToBank }) => [
      ...problemsForCustomer(messageToCaller, facts, allowed, work.reading.language),
      ...[...numbersIn(reportToBank)].filter((n) => !allowed.has(n)).map((n) => `reportToBank: ${n} is not in the information`),
    ],
    runId: work.runId, messageId: work.message.id,
  });
}

/** A small model sometimes slips in a letter from another language. */
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Bengali}\p{Script=Common}\p{Script=Inherited}]/u;
/** A freeze is not a refund. */
const SAYS_MONEY_IS_BACK = /recover|refunded|উদ্ধার/i;
const BANGLA_LETTERS = /\p{Script=Bengali}/u;

export function problemsForCustomer(
  text: string, facts: Pick<ClosingFacts, 'mayShareDetails' | 'ownAccounts'> & { outcome?: Outcome }, allowed: Set<number>, language?: Reading['language'],
): string[] {
  const numbers = [...numbersIn(text)];
  const accounts = (text.match(/\b(?:BC|DW|NB|OH|SK)-\d+/g) ?? []).filter((id) => !facts.ownAccounts.includes(id));
  return [
    ...(OTHER_SCRIPT.test(text) ? ['messageToCaller: use only Bangla or English letters'] : []),
    ...((facts.outcome === 'RECOVERED' || facts.outcome === 'PARTIAL') && SAYS_MONEY_IS_BACK.test(text) ? ['messageToCaller: the customer does not have the money back. Say that it is frozen or held'] : []),
    ...(language && language !== 'BANGLA' && BANGLA_LETTERS.test(text) ? [`messageToCaller: the language is ${language}, so use only English letters`] : []),
    ...numbers.filter((n) => !allowed.has(n)).map((n) => `messageToCaller: ${n} is not in the information`),
    ...accounts.map((id) => `messageToCaller: must not name the account ${id}`),
    ...(!facts.mayShareDetails && numbers.length > 0 ? ['messageToCaller: must not contain amounts'] : []),
  ];
}

/** Numbers of 100 or more, in English or Bangla digits. Ids such as TX-123 and NB-1864 are not amounts. */
export function numbersIn(text: string): Set<number> {
  const english = text.replace(/[০-৯]/g, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)));
  const withoutIds = english.replace(/\b[A-Z]{1,6}-[A-Z]?\d+\b/g, ' ').replace(/\b\d{4}-\d{2}(?:-\d{2})?\b|\b\d{1,2}:\d{2}\b/g, ' ');
  return new Set((withoutIds.match(/\d[\d,]*/g) ?? []).map((n) => Number(n.replaceAll(',', ''))).filter((n) => n >= 100));
}

/** Used when no AI answers. Plain, but true. */
function plainClosing(facts: ClosingFacts): z.infer<typeof closingSchema> {
  const own = facts.mayShareDetails ? OUTCOME_TEXT[facts.outcome] : 'Your report was received and handled. Please ask the account owner to contact their own bank.';
  return {
    messageToCaller: own,
    reportToBank: [`Outcome: ${facts.outcome}. ${facts.reason}`, ...facts.whatHappened, ...facts.unsureAbout.map((item) => `Unsure: ${item}`)].join(' '),
  };
}

const OUTCOME_TEXT: Record<Outcome, string> = {
  RECOVERED: 'The reported money is frozen / অভিযোগের টাকা ফ্রিজ করা হয়েছে। Your bank will contact you about getting it back.',
  PARTIAL: 'Part of the reported money is frozen / অভিযোগের টাকার একটি অংশ ফ্রিজ করা হয়েছে। Your bank will contact you about the next steps.',
  LOST: 'We are sorry. We could not freeze the money in time / দুঃখিত, সময়মতো টাকা ফ্রিজ করা যায়নি। Please contact your bank and the police.',
  REJECTED: 'We checked the records and could not act on this request / রেকর্ড দেখে এই অনুরোধে ব্যবস্থা নেওয়া যায়নি। Please contact your bank if you have more information.',
  DUPLICATE: 'We are already working on this matter / বিষয়টি নিয়ে আগে থেকেই কাজ চলছে।',
  RELEASED: 'The freeze on your money was lifted / আপনার টাকার ফ্রিজ তুলে নেওয়া হয়েছে।',
  RELEASE_REFUSED: 'The freeze stays for now / আপাতত ফ্রিজ থাকছে। Please contact your bank with more proof.',
};
