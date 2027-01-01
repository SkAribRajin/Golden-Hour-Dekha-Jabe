import type { Advice } from '../investigation/officer-advice.ts';
import { whyAlike, type Situation } from '../investigation/situation.ts';
import { redactPhones } from '../privacy/redact.ts';
import type { Database } from './database.ts';

const MOST_ADVICE = 3;

export interface Correction { id: number; bank: string; writtenBy: string; was: string; shouldBe: string; why: string; at: Date }

/** What officers said about wrong decisions. */
export class CorrectionStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async add(caseId: number, correction: Omit<Correction, 'id' | 'at'>): Promise<void> {
    await this.db.query('INSERT INTO corrections (case_id, bank, written_by, was, should_be, why) VALUES ($1, $2, $3, $4, $5, $6)',
      [caseId, correction.bank, correction.writtenBy, correction.was, correction.shouldBe, redactPhones(correction.why)]);
  }

  /** A bank can take back only its own correction. */
  async remove(id: number, bank: string): Promise<boolean> {
    return (await this.db.query('UPDATE corrections SET removed_at = now() WHERE id = $1 AND bank = $2 AND removed_at IS NULL RETURNING id', [id, bank])).length > 0;
  }

  async ofCase(caseId: number): Promise<Correction[]> {
    return (await this.db.query('SELECT * FROM corrections WHERE case_id = $1 AND removed_at IS NULL ORDER BY id', [caseId])).map((row) => ({
      id: Number(row.id), bank: row.bank, writtenBy: row.written_by, was: row.was, shouldBe: row.should_be, why: row.why, at: new Date(row.created_at),
    }));
  }

  /** The newest corrections of other cases that are like this one. */
  async adviceFor(caseId: number, situation: Situation): Promise<Advice[]> {
    await this.db.query('UPDATE cases SET situation = $2 WHERE id = $1', [caseId, JSON.stringify(situation)]);
    const rows = await this.db.query(
      `SELECT k.*, c.situation FROM corrections k JOIN cases c ON c.id = k.case_id
       WHERE k.removed_at IS NULL AND k.case_id <> $1 AND c.situation IS NOT NULL ORDER BY k.id DESC LIMIT 100`, [caseId]);
    return rows.flatMap((row) => {
      const alike = whyAlike(situation, row.situation);
      return alike ? [{ id: `C${row.id}`, bank: row.bank, systemSaid: row.was, officerSays: row.should_be, why: row.why, alike }] : [];
    }).slice(0, MOST_ADVICE);
  }
}
