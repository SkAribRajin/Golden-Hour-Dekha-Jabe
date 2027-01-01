import { extractText } from 'unpdf';
import { z } from 'zod';
import type { AiClient } from '../ai/ai-client.ts';
import { RULE_MAKERS } from '../banks.ts';
import type { CityClient } from '../city/client.ts';
import type { CityDocument } from '../city/records.ts';
import type { Database } from '../store/database.ts';

export interface BankDocument {
  id: string;
  issuer: string;
  title: string;
  effective: string;
  replaces: string | null;
  body: string;
}

const transcriptSchema = z.object({ text: z.string().describe('All text of the document, in reading order') });

/** The bank documents as text, prepared once and kept in the database. */
export class DocumentLibrary {
  private readonly db: Database;
  private readonly city: CityClient;
  private readonly ai: AiClient;

  constructor(db: Database, city: CityClient, ai: AiClient) {
    this.db = db;
    this.city = city;
    this.ai = ai;
  }

  /** Reads every document we don't have yet. The library is the same for every run, so this works only once. */
  async prepare(): Promise<void> {
    const known = new Set((await this.db.query('SELECT doc_id FROM documents WHERE run_id IS NULL')).map((row) => row.doc_id));
    const missing = (await this.city.readDocuments()).filter((document) => !known.has(document.id));
    const failed: string[] = [];
    for (const document of missing) await this.save(document, null).catch(() => failed.push(document.id));
    if (missing.length) console.log(`Prepared ${missing.length - failed.length} bank documents`);
    if (failed.length) throw new Error(`Could not read ${failed.join(', ')}`);
  }

  async replaceDuringRun(runId: number, withdrawn: string, document: CityDocument): Promise<void> {
    await this.save(document, runId);
    await this.db.query('INSERT INTO withdrawn_documents (run_id, doc_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [runId, withdrawn]);
  }

  /** Documents that count: from an office that can make rules, already in force, not replaced and not withdrawn. */
  async inForce(issuers: string[], runId: number | null, cityDate: Date): Promise<BankDocument[]> {
    const today = dhakaDate(cityDate);
    return (await this.issued(issuers, runId, cityDate)).filter((document) => document.effective <= today);
  }

  /** Also includes changes that are announced but have not started. Good for answering questions, never for freeze rules. */
  async issued(issuers: string[], runId: number | null, cityDate: Date): Promise<BankDocument[]> {
    const today = dhakaDate(cityDate);
    const allowed = issuers.filter((issuer) => RULE_MAKERS.includes(issuer));
    const rows = await this.db.query(
      `SELECT doc_id, issuer, title, to_char(effective, 'YYYY-MM-DD') AS effective, replaces, body FROM documents d
       WHERE issuer = ANY($1) AND (run_id IS NULL OR run_id = $2) AND issued <= $3
         AND NOT EXISTS (SELECT 1 FROM withdrawn_documents w WHERE w.run_id = $2 AND w.doc_id = d.doc_id)
       ORDER BY effective DESC, doc_id`,
      [allowed, runId, today]);
    const replaced = new Set(rows.filter((row) => row.effective <= today).map((row) => row.replaces));
    return rows.filter((row) => !replaced.has(row.doc_id)).map((row) => ({
      id: row.doc_id, issuer: row.issuer, title: row.title, effective: row.effective, replaces: row.replaces, body: row.body,
    }));
  }

  private async save(document: CityDocument, runId: number | null): Promise<void> {
    const body = document.body ?? (await this.readPdf(document));
    await this.db.query(
      `INSERT INTO documents (run_id, doc_id, issuer, title, issued, effective, replaces, body)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
      [runId, document.id, document.issuer, document.title, document.issued, document.effective, document.replaces, body]);
  }

  /** Most PDFs contain text. Only scans need the AI. */
  private async readPdf(document: CityDocument): Promise<string> {
    const pdf = await this.city.download(document.attachment!.url);
    const { text } = await extractText(new Uint8Array(pdf), { mergePages: true });
    if (text.trim().length > 100) return text;
    const transcript = await this.ai.ask({
      task: 'read scanned document', care: 'quick', input: { title: document.title }, answer: transcriptSchema,
      system: 'Copy all text of this scanned bank document exactly. Do not summarise, translate or add anything.',
      files: [{ id: document.id, pdfBase64: pdf.toString('base64') }], runId: null, messageId: null,
    });
    return transcript.text;
  }
}

function dhakaDate(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
}
