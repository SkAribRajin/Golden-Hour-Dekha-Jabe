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
  /** Ids of transfers, accounts, files or documents behind this step. */
  evidence?: string[];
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
}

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

  async openCases(runId: number): Promise<CaseSummary[]> {
    const rows = await this.db.query(
      `SELECT id, summary, payments FROM cases WHERE run_id = $1 AND status = 'OPEN' ORDER BY id`, [runId]);
    return rows.map((row) => ({ id: Number(row.id), summary: row.summary, payments: row.payments }));
  }

  async saveInvestigation(caseId: number, trail: MoneyTrail, facts: Fact[]): Promise<void> {
    const holders = trail.holders.map(({ record, ...holder }) => ({ ...holder, bank: record.account.bank, type: record.account.type }));
    await this.db.query('UPDATE cases SET trail = $2, facts = $3 WHERE id = $1',
      [caseId, JSON.stringify({ ...trail, holders }), JSON.stringify(facts)]);
  }

  async saveJudgement(caseId: number, judgement: Judgement): Promise<void> {
    await this.db.query('UPDATE cases SET judgement = $2, unsure = $3 WHERE id = $1',
      [caseId, JSON.stringify(redactPhones(judgement)), JSON.stringify(redactPhones(judgement.unsureAbout))]);
  }

  async addStep(runId: number, messageId: string, step: Step): Promise<void> {
    const safe = redactPhones(step);
    await this.db.query(
      `INSERT INTO steps (run_id, message_id, actor, title, result, reason, evidence, failed, city_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [runId, messageId, safe.actor, safe.title, safe.result, safe.reason ?? null, JSON.stringify(safe.evidence ?? []),
        safe.failed ?? false, safe.cityTime ?? null]);
  }
}
