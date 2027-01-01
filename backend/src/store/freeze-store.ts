import type { Database } from './database.ts';

export interface SavedFreeze {
  freezeId: string;
  accountId: string;
  bank: string;
  amount: number;
  kind: 'TEMPORARY' | 'PERMANENT';
  status: 'ACTIVE' | 'UNDER_REVIEW' | 'LAPSED' | 'RELEASED';
  basis: string;
  trace: string[];
  expiresAt: Date | null;
}

/** The freezes we asked for, as far as the banks' answers tell us. */
export class FreezeStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  /** Saving the same freeze again only extends it, as when a temporary freeze is renewed. */
  async save(runId: number, caseId: number, freeze: SavedFreeze): Promise<void> {
    await this.db.query(
      `INSERT INTO freezes (run_id, case_id, freeze_id, account_id, bank, amount, kind, status, basis, trace, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (run_id, freeze_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, amount = EXCLUDED.amount`,
      [runId, caseId, freeze.freezeId, freeze.accountId, freeze.bank, freeze.amount, freeze.kind, freeze.status, freeze.basis,
        JSON.stringify(freeze.trace), freeze.expiresAt]);
  }

  async confirm(runId: number, freezeId: string, basis: string): Promise<void> {
    await this.db.query(
      `UPDATE freezes SET kind = 'PERMANENT', status = 'ACTIVE', basis = $3, expires_at = NULL WHERE run_id = $1 AND freeze_id = $2`,
      [runId, freezeId, basis]);
  }

  async setStatus(runId: number, freezeIds: string[], status: SavedFreeze['status']): Promise<void> {
    await this.db.query('UPDATE freezes SET status = $3 WHERE run_id = $1 AND freeze_id = ANY($2)', [runId, freezeIds, status]);
  }

  async ofCase(caseId: number): Promise<SavedFreeze[]> {
    return (await this.db.query('SELECT * FROM freezes WHERE case_id = $1 ORDER BY created_at', [caseId])).map(toFreeze);
  }

  /** The case that made a freeze, or `null` when it was made before our time. */
  async find(runId: number, freezeId: string): Promise<{ caseId: number; freeze: SavedFreeze } | null> {
    const [row] = await this.db.query('SELECT * FROM freezes WHERE run_id = $1 AND freeze_id = $2', [runId, freezeId]);
    return row ? { caseId: Number(row.case_id), freeze: toFreeze(row) } : null;
  }
}

function toFreeze(row: Record<string, any>): SavedFreeze {
  return {
    freezeId: row.freeze_id, accountId: row.account_id, bank: row.bank, amount: row.amount, kind: row.kind, status: row.status,
    basis: row.basis, trace: row.trace, expiresAt: row.expires_at ? new Date(row.expires_at) : null,
  };
}
