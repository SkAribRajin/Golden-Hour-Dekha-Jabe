import type { CallerAnswer, Info, Outcome } from '../city/records.ts';
import type { CustomerMessage } from '../city/types.ts';
import type { Fact } from '../investigation/facts.ts';
import type { Judgement } from '../investigation/judge-theft.ts';
import type { MoneyTrail } from '../investigation/money-trail.ts';
import type { Reading } from '../investigation/read-message.ts';
import { redactPhones } from '../privacy/redact.ts';
import type { Database } from './database.ts';

export interface Step {
  actor: 'AI' | 'CODE' | 'CITY';
  title: string;
  result: string;
  reason?: string;
  /** Ids of transfers, accounts, statements or files behind this step. */
  evidence?: string[];
  /** Ids of the bank documents behind this step. */
  documents?: string[];
  failed?: boolean;
  cityTime?: string;
}

export interface SavedMessage {
  message: CustomerMessage;
  reading: Reading | null;
  caseId: number | null;
}

export interface CaseSummary {
  id: number;
  summary: string;
  payments: string[];
  closed: boolean;
}

/** The verdict, and whether the customer had already answered our question when it was made. */
export type SavedJudgement = Judgement & { heardCustomer: boolean };

/** Our own records of messages, cases and steps. Phone numbers are hidden before anything is saved. */
export class CaseStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async addMessage(runId: number, message: CustomerMessage): Promise<void> {
    await this.db.query(
      `INSERT INTO messages (run_id, message_id, bank, customer_id, payload) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (run_id, message_id) DO NOTHING`,
      [runId, message.id, message.bank, message.customer.id, JSON.stringify(redactPhones(message))]);
  }

  async unfinishedMessages(runId: number): Promise<SavedMessage[]> {
    const rows = await this.db.query(
      `SELECT payload, reading, case_id FROM messages
       WHERE run_id = $1 AND status IN ('WAITING', 'READ') ORDER BY (payload->>'n')::int`, [runId]);
    return rows.map((row) => ({ message: row.payload, reading: row.reading, caseId: row.case_id === null ? null : Number(row.case_id) }));
  }

  async saveReading(runId: number, messageId: string, reading: Reading, caseId: number | null): Promise<void> {
    await this.db.query(
      `UPDATE messages SET reading = $3, case_id = $4, status = 'READ' WHERE run_id = $1 AND message_id = $2`,
      [runId, messageId, JSON.stringify(redactPhones(reading)), caseId]);
  }

  async finishMessage(runId: number, messageId: string, status: 'DONE' | 'FAILED'): Promise<void> {
    await this.db.query('UPDATE messages SET status = $3 WHERE run_id = $1 AND message_id = $2', [runId, messageId, status]);
  }

  async openCase(runId: number, kind: string, summary: string, payments: string[]): Promise<number> {
    const rows = await this.db.query(
      'INSERT INTO cases (run_id, kind, summary, payments) VALUES ($1, $2, $3, $4) RETURNING id',
      [runId, kind, redactPhones(summary), JSON.stringify(payments)]);
    return Number(rows[0]!.id);
  }

  async casesOfRun(runId: number): Promise<CaseSummary[]> {
    const rows = await this.db.query('SELECT id, summary, payments, status FROM cases WHERE run_id = $1 ORDER BY id', [runId]);
    return rows.map((row) => ({ id: Number(row.id), summary: row.summary, payments: row.payments, closed: row.status === 'CLOSED' }));
  }

  async cityCaseId(caseId: number): Promise<string | null> {
    return (await this.db.query('SELECT city_case_id FROM cases WHERE id = $1', [caseId]))[0]?.city_case_id ?? null;
  }

  async saveCityCaseId(caseId: number, cityCaseId: string): Promise<void> {
    await this.db.query('UPDATE cases SET city_case_id = $2 WHERE id = $1', [caseId, cityCaseId]);
  }

  async savePayments(caseId: number, payments: string[]): Promise<void> {
    await this.db.query('UPDATE cases SET payments = $2 WHERE id = $1', [caseId, JSON.stringify(payments)]);
  }

  async savedJudgement(caseId: number): Promise<SavedJudgement | null> {
    return (await this.db.query('SELECT judgement FROM cases WHERE id = $1', [caseId]))[0]?.judgement ?? null;
  }

  async messagesOf(caseId: number): Promise<CustomerMessage[]> {
    return (await this.db.query(`SELECT payload FROM messages WHERE case_id = $1 ORDER BY (payload->>'n')::int`, [caseId]))
      .map((row) => row.payload);
  }

  async closeCase(caseId: number, outcome: Outcome, messageToCaller: string, reportToBank: string, unsure: string[]): Promise<void> {
    await this.db.query(
      `UPDATE cases SET status = 'CLOSED', outcome = $2, message_to_caller = $3, report_to_bank = $4, unsure = $5, closed_at = now() WHERE id = $1`,
      [caseId, outcome, redactPhones(messageToCaller), redactPhones(reportToBank), JSON.stringify(redactPhones(unsure))]);
  }

  /** Other cases in this run whose stolen money reached one of these accounts. */
  async casesSharingAccounts(runId: number, caseId: number, accountIds: string[]): Promise<{ caseId: number; accountId: string; verdict: string | null }[]> {
    const rows = await this.db.query(
      `SELECT c.id, holder->>'accountId' AS account_id, c.judgement->>'verdict' AS verdict
       FROM cases c, jsonb_array_elements(c.trail->'holders') AS holder
       WHERE c.run_id = $1 AND c.id <> $2 AND holder->>'accountId' = ANY($3)`, [runId, caseId, accountIds]);
    return rows.map((row) => ({ caseId: Number(row.id), accountId: row.account_id, verdict: row.verdict }));
  }

  async linkCases(caseId: number, others: number[]): Promise<void> {
    const add = `UPDATE cases SET linked_cases = (SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(linked_cases || $2::jsonb) AS x) WHERE id = $1`;
    await this.db.query(add, [caseId, JSON.stringify(others)]);
    for (const other of others) await this.db.query(add, [other, JSON.stringify([caseId])]);
  }

  async saveReply(runId: number, messageId: string, reply: string): Promise<void> {
    await this.db.query('UPDATE messages SET reply = $3 WHERE run_id = $1 AND message_id = $2', [runId, messageId, redactPhones(reply)]);
  }

  async hasReply(runId: number, messageId: string): Promise<boolean> {
    return (await this.db.query('SELECT reply FROM messages WHERE run_id = $1 AND message_id = $2', [runId, messageId]))[0]?.reply != null;
  }

  async saveCallerUpdate(runId: number, messageId: string, info: string, answer: CallerAnswer): Promise<void> {
    await this.db.query(
      'INSERT INTO caller_updates (run_id, message_id, info, answer) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
      [runId, messageId, info, JSON.stringify(redactPhones(answer))]);
  }

  async callerUpdate(runId: number, messageId: string, info: Info): Promise<CallerAnswer | null> {
    return (await this.db.query('SELECT answer FROM caller_updates WHERE run_id = $1 AND message_id = $2 AND info = $3',
      [runId, messageId, info]))[0]?.answer ?? null;
  }

  /** How many transfers we have been told about on these accounts. A higher number means that money moved. */
  async transfersSeen(runId: number, accountIds: string[]): Promise<number> {
    const rows = await this.db.query(
      `SELECT count(*) AS seen FROM events WHERE run_id = $1 AND kind = 'TRANSFER_SEEN' AND payload->>'account_id' = ANY($2)
         AND payload->'transfer'->>'dir' = 'OUT'`, [runId, accountIds]);
    return Number(rows[0]!.seen);
  }

  async noticesOf(bank: string): Promise<{ id: string; text: string }[]> {
    const rows = await this.db.query('SELECT id, text FROM notices WHERE bank = $1 AND removed_at IS NULL ORDER BY id', [bank]);
    return rows.map((row) => ({ id: `NOTICE-${row.id}`, text: row.text }));
  }

  async saveInvestigation(caseId: number, trail: MoneyTrail, facts: Fact[]): Promise<void> {
    const holders = trail.holders.map(({ record, ...holder }) => ({ ...holder, bank: record.account.bank, type: record.account.type }));
    await this.db.query('UPDATE cases SET trail = $2, facts = $3 WHERE id = $1',
      [caseId, JSON.stringify({ ...trail, holders }), JSON.stringify(facts)]);
  }

  async saveJudgement(caseId: number, judgement: SavedJudgement): Promise<void> {
    await this.db.query('UPDATE cases SET judgement = $2, unsure = $3 WHERE id = $1',
      [caseId, JSON.stringify(redactPhones(judgement)), JSON.stringify(redactPhones(judgement.unsureAbout))]);
  }

  /** A release has no accounts to judge, but its decision and facts are kept in the same place. */
  async saveReleaseDecision(caseId: number, facts: Fact[], decision: { decision: string; reason: string; facts: string[]; unsureAbout: string[] }): Promise<void> {
    const judgement = { verdict: decision.decision, reason: decision.reason, facts: decision.facts, unsureAbout: decision.unsureAbout, accounts: [], heardCustomer: true };
    await this.db.query('UPDATE cases SET facts = $2, judgement = $3, unsure = $4 WHERE id = $1',
      [caseId, JSON.stringify(facts), JSON.stringify(redactPhones(judgement)), JSON.stringify(redactPhones(decision.unsureAbout))]);
  }

  async hasStep(runId: number, messageId: string, title: string): Promise<boolean> {
    return (await this.db.query('SELECT 1 FROM steps WHERE run_id = $1 AND message_id = $2 AND title = $3 LIMIT 1', [runId, messageId, title])).length > 0;
  }

  async addStep(runId: number, messageId: string, step: Step): Promise<void> {
    const safe = redactPhones(step);
    await this.db.query(
      `INSERT INTO steps (run_id, message_id, actor, title, result, reason, evidence, documents, failed, city_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [runId, messageId, safe.actor, safe.title, safe.result, safe.reason ?? null, JSON.stringify(safe.evidence ?? []),
        JSON.stringify(safe.documents ?? []),
        safe.failed ?? false, safe.cityTime ?? null]);
  }
}
