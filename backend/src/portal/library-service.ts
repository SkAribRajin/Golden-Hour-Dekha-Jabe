import type { Database } from '../store/database.ts';
import { iso } from './case-records.ts';
import type { DocumentView, NoticeView, QuestionView } from './shapes.ts';
import type { Viewer } from './visibility.ts';

/** What a bank writes and reads: its notices, its documents, and the questions we answered with them. */
export class LibraryService {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async notices(bank: string): Promise<NoticeView[]> {
    const rows = await this.db.query('SELECT * FROM notices WHERE bank = $1 ORDER BY removed_at IS NOT NULL, id DESC LIMIT 100', [bank]);
    return rows.map((row) => ({
      id: Number(row.id), text: row.text, writtenBy: row.written_by, at: iso(row.updated_at)!, removedAt: iso(row.removed_at), replaces: row.replaces && Number(row.replaces),
    }));
  }

  async addNotice(bank: string, text: string, by: string): Promise<void> {
    await this.db.query('INSERT INTO notices (bank, text, written_by) VALUES ($1, $2, $3)', [bank, text, by]);
  }

  /** One statement, so the old and the new notice are never both in use. The old one stays in the history. */
  async replaceNotice(bank: string, id: number, text: string, by: string): Promise<boolean> {
    const rows = await this.db.query(
      `WITH old AS (UPDATE notices SET removed_at = now() WHERE id = $1 AND bank = $2 AND removed_at IS NULL RETURNING id)
       INSERT INTO notices (bank, text, written_by, replaces) SELECT $2, $3, $4, id FROM old RETURNING id`, [id, bank, text, by]);
    return rows.length > 0;
  }

  async removeNotice(bank: string, id: number): Promise<boolean> {
    return (await this.db.query('UPDATE notices SET removed_at = now() WHERE id = $1 AND bank = $2 AND removed_at IS NULL RETURNING id', [id, bank])).length > 0;
  }

  /** The bank's own documents and the City Banking Office's. A change made during a run is marked with that run. */
  async documents(bank: string | null): Promise<DocumentView[]> {
    const rows = await this.db.query(
      `SELECT d.doc_id, d.issuer, d.title, to_char(d.issued, 'YYYY-MM-DD') AS issued, to_char(d.effective, 'YYYY-MM-DD') AS effective, r.city_run_id,
         d.effective > (now() AT TIME ZONE 'Asia/Dhaka')::date AS not_yet,
         (SELECT min(n.doc_id) FROM documents n WHERE n.replaces = d.doc_id AND n.run_id IS NULL AND n.effective <= (now() AT TIME ZONE 'Asia/Dhaka')::date) AS replaced_by,
         (SELECT string_agg(w.city_run_id, ', ' ORDER BY w.id DESC) FROM (SELECT x.city_run_id, x.id FROM withdrawn_documents y JOIN runs x ON x.id = y.run_id
            WHERE y.doc_id = d.doc_id ORDER BY x.id DESC LIMIT 3) w) AS withdrawn_in
       FROM documents d LEFT JOIN runs r ON r.id = d.run_id
       WHERE d.id IN (SELECT max(id) FROM documents GROUP BY doc_id) AND ($1::text IS NULL OR d.issuer IN ($1, 'CITY'))
       ORDER BY d.issuer = 'CITY', d.effective DESC, d.doc_id`, [bank]);
    return rows.map((row) => ({
      id: row.doc_id, issuer: row.issuer, title: row.title, issued: row.issued, effective: row.effective,
      state: row.replaced_by ? 'REPLACED' : row.not_yet ? 'NOT_YET' : 'IN_FORCE',
      note: row.replaced_by ? `Replaced by ${row.replaced_by}` : row.withdrawn_in ? `Withdrawn during run ${row.withdrawn_in}, in force in other runs`
        : row.city_run_id ? `Issued during run ${row.city_run_id}` : null,
    }));
  }

  async documentText(bank: string | null, docId: string): Promise<{ text: string } | null> {
    const row = (await this.db.query(`SELECT body FROM documents WHERE doc_id = $2 AND ($1::text IS NULL OR issuer IN ($1, 'CITY')) ORDER BY id DESC LIMIT 1`, [bank, docId]))[0];
    return row ? { text: row.body } : null;
  }

  /** Messages that needed no case. */
  async questions(viewer: Viewer, runId?: number): Promise<QuestionView[]> {
    const rows = await this.db.query(
      `SELECT m.*, r.city_run_id,
         (SELECT coalesce(jsonb_agg(DISTINCT d), '[]') FROM steps s, jsonb_array_elements_text(s.documents) d WHERE s.run_id = m.run_id AND s.message_id = m.message_id) AS sources,
         (SELECT coalesce(sum(cost_usd), 0) FROM ai_calls a WHERE a.run_id = m.run_id AND a.message_id = m.message_id) AS cost
       FROM messages m JOIN runs r ON r.id = m.run_id
       WHERE m.case_id IS NULL AND m.reading IS NOT NULL AND ($1::text IS NULL OR m.bank = $1) AND ($2::bigint IS NULL OR m.run_id = $2)
       ORDER BY m.run_id DESC, (m.payload->>'n')::int DESC LIMIT 100`, [viewer.bank, runId ?? null]);
    return rows.map((row) => ({
      id: row.message_id, run: row.city_run_id, at: row.payload.at, bank: row.bank, customer: row.payload.customer.name, text: row.payload.text,
      request: row.reading.request, reply: row.reply, sources: row.sources, status: row.status, costUsd: Number(row.cost),
    }));
  }
}
