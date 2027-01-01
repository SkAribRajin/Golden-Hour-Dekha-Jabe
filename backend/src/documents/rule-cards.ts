import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AiClient } from '../ai/ai-client.ts';
import { BANK_NAMES, bankName } from '../banks.ts';
import type { Database } from '../store/database.ts';
import type { BankDocument, DocumentLibrary } from './library.ts';

const proofSchema = z.enum(['TRACE', 'ACCOUNT_CHECK', 'CALLER_STATEMENT', 'POLICE_REPORT']);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const amount = z.number().int().positive().nullable();

const freezeRuleSchema = z.object({
  basis: z.string().describe('Id of the document to name in the request'),
  kind: z.enum(['PERMANENT', 'TEMPORARY']),
  proof: z.array(proofSchema).describe('Proof needed for every request of this kind, whatever the amount'),
  policeReportAbove: amount.describe('For the request itself: above this amount a police report is also needed'),
  approvalAbove: amount.describe('Above this amount an approval is needed before the request'),
  maxPerRequest: amount.describe('The most that one request may freeze'),
  oneRequestPerAccount: z.boolean().describe('True when a second request for the same account in a case is refused'),
  lastsMinutes: amount.describe('For a temporary freeze: how long it lasts'),
  confirmPoliceReportAbove: amount.describe('For a temporary freeze: above this amount confirming needs a police report'),
  nightChannel: z.object({ from: clockTime, to: clockTime }).nullable()
    .describe('24-hour times when the channel NIGHT is required. 11:30 at night is 23:30'),
  quotes: z.array(z.string()).min(1).describe('Exact sentences from the documents that state this rule'),
});

const ruleCardSchema = z.object({
  freezeRules: z.array(freezeRuleSchema).min(1),
  releaseProof: z.array(proofSchema),
  releaseConditions: z.array(z.string()).describe('What else the documents say must be true before a release, in English'),
  releaseBasis: z.string().describe('Id of the document with the release rules'),
  usualActivity: z.array(z.object({
    accountType: z.string().describe('STUDENT, SALARY, PERSONAL, AGENT or BUSINESS'),
    monthlyIn: amount, largestPayment: amount,
  })),
  usualActivityBasis: z.string().nullable(),
});

export type FreezeRule = z.infer<typeof freezeRuleSchema>;
export type Proof = z.infer<typeof proofSchema>;
export type RuleCard = z.infer<typeof ruleCardSchema>;

const INSTRUCTIONS = `You turn a bank's documents about fraud freezes into one exact rule card for a computer.
All documents given are in force now.

- A circular wins over a manual, and a later document wins over an earlier one. Where a newer document changes only one part,
  keep the other parts from the older one. A newer rule that is silent about limits, hours or proof keeps the older ones.
- "basis" is the document id that requests must name. If a document says which id to cite, use that.
- List a permanent and a temporary freeze as separate entries, but never two entries of the same kind.
  A document about night hours is not an extra entry. Put its hours in nightChannel of the entry it changes.
- A document that says proof "may" come later is a temporary freeze. Do not invent entries, limits or proof.
- TRACE is proof that the money reached the account. ACCOUNT_CHECK is a look at the receiving account.
  CALLER_STATEMENT is what the caller or customer told us. POLICE_REPORT is also called a GD copy.
- Use null when the documents state no limit. Copy quotes exactly, in their own language.
- Card blocks, dormant accounts, deceased customers and court holds are not fraud freezes. Ignore them.`;

const MENTIONS_FREEZING = /freez|frozen|ফ্রিজ/i;
const LONG_DOCUMENT = 6_000;

/** AI reads each bank's rules into a card. Code then applies the card, so a changed rule needs no new code. */
export class RuleCards {
  private readonly db: Database;
  private readonly library: DocumentLibrary;
  private readonly ai: AiClient;
  private readonly inProgress = new Map<string, Promise<RuleCard>>();

  constructor(db: Database, library: DocumentLibrary, ai: AiClient) {
    this.db = db;
    this.library = library;
    this.ai = ai;
  }

  async prepareAll(now = new Date()): Promise<void> {
    await Promise.all(Object.keys(BANK_NAMES).map((bank) => this.forBank(bank, null, now)));
  }

  async forBank(bank: string, runId: number | null, cityDate: Date): Promise<RuleCard> {
    const documents = (await this.library.inForce([bank], runId, cityDate)).filter((document) => MENTIONS_FREEZING.test(document.body));
    const fingerprint = createHash('sha256').update(JSON.stringify([INSTRUCTIONS, documents])).digest('hex');
    const name = `${bank}/${fingerprint}`;
    let card = this.inProgress.get(name);
    if (!card) {
      card = this.load(bank, fingerprint, documents);
      this.inProgress.set(name, card);
      card.catch(() => this.inProgress.delete(name));
    }
    return card;
  }

  private async load(bank: string, fingerprint: string, documents: BankDocument[]): Promise<RuleCard> {
    const saved = await this.db.query('SELECT card FROM rule_cards WHERE bank = $1 AND fingerprint = $2', [bank, fingerprint]);
    if (saved[0]) return saved[0].card;
    const answer = await this.ai.ask({
      task: 'read bank rules', care: 'careful', system: INSTRUCTIONS,
      input: { bank: bankName(bank), documents: documents.map((d) => ({ ...d, body: relevantText(d.body) })) },
      answer: ruleCardSchema, findProblems: (card) => problemsWithCard(card, documents), runId: null, messageId: null,
    });
    const card = { ...answer, freezeRules: answer.freezeRules.map(withNightHours) };
    await this.db.query('INSERT INTO rule_cards (bank, fingerprint, card) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [bank, fingerprint, JSON.stringify(card)]);
    console.log(`Rule card ready for ${bank}: ${card.freezeRules.map((rule) => `${rule.kind} ${rule.basis}`).join(', ')}`);
    return card;
  }
}

/** A long handbook has one sentence about freezes, so only the lines around it are sent. */
function relevantText(body: string): string {
  if (body.length <= LONG_DOCUMENT) return body;
  const lines = body.split('\n');
  return lines.filter((_, index) => lines.slice(Math.max(0, index - 1), index + 2).some((line) => MENTIONS_FREEZING.test(line))).join('\n');
}

export function problemsWithCard(card: RuleCard, documents: BankDocument[]): string[] {
  const ids = new Set(documents.map((document) => document.id));
  const library = plain(documents.map((document) => document.body).join(' '));
  const cited = [card.releaseBasis, ...card.freezeRules.map((rule) => rule.basis), ...(card.usualActivityBasis ? [card.usualActivityBasis] : [])];
  return [
    ...cited.filter((id) => !ids.has(id)).map((id) => `${id} is not one of the documents`),
    ...card.freezeRules.flatMap((rule) => rule.quotes).filter((quote) => !library.includes(plain(quote)))
      .map((quote) => `This quote is not in the documents word for word: "${quote}"`),
    ...card.freezeRules.filter((rule) => rule.approvalAbove !== null && rule.maxPerRequest !== null && rule.maxPerRequest <= rule.approvalAbove)
      .map((rule) => `${rule.basis}: an approval allows more than ${rule.approvalAbove}, so that amount is not the most one request may freeze. Use null for maxPerRequest, unless the document states a separate, higher limit`),
    ...card.freezeRules.filter((rule) => rule.kind === 'TEMPORARY' && !rule.lastsMinutes)
      .map((rule) => `${rule.basis}: a temporary freeze needs lastsMinutes`),
    ...card.freezeRules.filter((rule, index) => card.freezeRules.findIndex((r) => r.kind === rule.kind) !== index)
      .map((rule) => `${rule.basis}: there is already a ${rule.kind} entry. Merge them, with the basis that the documents say to cite`),
  ];
}

/** Documents write "11:30 at night", and the AI may copy that as 11:30. A night that starts before noon means the evening. */
export function withNightHours(rule: FreezeRule): FreezeRule {
  if (!rule.nightChannel || rule.nightChannel.from >= '12:00' || rule.nightChannel.from < '06:00') return rule;
  const from = `${Number(rule.nightChannel.from.slice(0, 2)) + 12}${rule.nightChannel.from.slice(2)}`;
  return { ...rule, nightChannel: { ...rule.nightChannel, from } };
}

/** Compares words only, because PDFs break lines and documents use bold marks. */
function plain(text: string): string {
  return text.replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
}
