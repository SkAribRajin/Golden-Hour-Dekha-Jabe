import type { CustomerMessage } from '../city/types.ts';
import type { Fact } from '../investigation/facts.ts';
import type { Movement } from '../investigation/money-trail.ts';
import type { SavedJudgement } from '../store/case-store.ts';
import type { Database, Row } from '../store/database.ts';
import type { RunView } from './shapes.ts';

/** A case as we saved it. This never leaves the server. CaseViews turns it into what one viewer may see. */
export interface CaseRecord {
  id: number;
  runId: number;
  run: string;
  kind: 'REPORT_THEFT' | 'RELEASE_FREEZE';
  summary: string;
  status: 'OPEN' | 'CLOSED';
  outcome: string | null;
  cityCaseId: string | null;
  payments: string[];
  trail: { movements: Movement[]; holders: { accountId: string; bank: string; received: number; stillThere: number }[]; cashedOut: number } | null;
  facts: Fact[];
  judgement: SavedJudgement | null;
  unsure: string[];
  messageToCaller: string | null;
  reportToBank: string | null;
  linkedCases: number[];
  banks: string[];
  freezes: { freeze_id: string; account_id: string; bank: string; amount: number; kind: 'TEMPORARY' | 'PERMANENT'; status: 'ACTIVE' | 'UNDER_REVIEW' | 'LAPSED' | 'RELEASED'; basis: string; expires_at: string | null }[];
  messages: { id: string; bank: string; status: string; reply: string | null; payload: CustomerMessage }[];
  costUsd: number;
  lastChange: string | null;
}

export interface StepRecord { id: number; messageId: string; messageBank: string; actor: 'AI' | 'CODE' | 'CITY'; title: string; result: string; reason: string | null; evidence: string[]; documents: string[]; failed: boolean; at: string | null }

/** A bank is involved when a message came through it, the stolen money left or reached an account there, or it holds a freeze. */
const INVOLVED_BANKS = `ARRAY(
  SELECT m.bank FROM messages m WHERE m.case_id = c.id
  UNION SELECT f.bank FROM freezes f WHERE f.case_id = c.id
  UNION SELECT h->>'bank' FROM jsonb_array_elements(c.trail->'holders') h
  UNION SELECT CASE split_part(v->>'from', '-', 1) WHEN 'BC' THEN 'BCB' WHEN 'DW' THEN 'DOEL' WHEN 'NB' THEN 'NEON' WHEN 'OH' THEN 'OHB' WHEN 'SK' THEN 'SKY' END
    FROM jsonb_array_elements(c.trail->'movements') v WHERE split_part(v->>'from', '-', 1) IN ('BC', 'DW', 'NB', 'OH', 'SK'))`;

const MOST_CASES = 200;

export class CaseRecords {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  /** Newest first. `bank` keeps only cases that involve it. */
  async find(filter: { bank: string | null; runId?: number; caseId?: number }): Promise<CaseRecord[]> {
    const rows = await this.db.query(
      `SELECT * FROM (
         SELECT c.*, r.city_run_id, r.status AS run_status, ${INVOLVED_BANKS} AS banks,
           (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.created_at), '[]') FROM freezes f WHERE f.case_id = c.id) AS freezes,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.message_id, 'bank', m.bank, 'status', m.status, 'reply', m.reply, 'payload', m.payload)
              ORDER BY (m.payload->>'n')::int), '[]') FROM messages m WHERE m.case_id = c.id) AS messages,
           (SELECT coalesce(sum(a.cost_usd), 0) FROM ai_calls a JOIN messages m ON m.run_id = a.run_id AND m.message_id = a.message_id WHERE m.case_id = c.id) AS cost,
           (SELECT max(s.city_time) FROM steps s JOIN messages m ON m.run_id = s.run_id AND m.message_id = s.message_id WHERE m.case_id = c.id) AS last_change
         FROM cases c JOIN runs r ON r.id = c.run_id
         WHERE ($2::bigint IS NULL OR c.run_id = $2) AND ($3::bigint IS NULL OR c.id = $3)
       ) found WHERE $1::text IS NULL OR $1 = ANY(banks) ORDER BY id DESC LIMIT ${MOST_CASES}`,
      [filter.bank, filter.runId ?? null, filter.caseId ?? null]);
    return rows.map(toRecord);
  }

  async stepsOf(caseId: number): Promise<StepRecord[]> {
    return (await this.db.query(
      `SELECT s.*, m.bank FROM steps s JOIN messages m ON m.run_id = s.run_id AND m.message_id = s.message_id WHERE m.case_id = $1 ORDER BY s.id`, [caseId]))
      .map(toStep);
  }

  async runs(): Promise<RunView[]> {
    const rows = await this.db.query(
      `SELECT r.*, e.city_time, e.received_at, now() AS now FROM runs r
       LEFT JOIN LATERAL (SELECT city_time, received_at FROM events WHERE run_id = r.id ORDER BY n DESC LIMIT 1) e ON true ORDER BY r.id DESC LIMIT 40`);
    return rows.map((row) => ({
      id: Number(row.id), name: row.city_run_id, status: row.status, cityTime: cityTimeOf(row), endsAt: iso(row.ends_at), secondsPerMinute: row.seconds_per_minute,
    }));
  }
}

/** The newest event tells us the city's time then. Since then it moved on at the speed of the run, but never past the end. */
function cityTimeOf(row: Row): string | null {
  if (!row.city_time) return null;
  if (row.status !== 'RUNNING' || !row.seconds_per_minute) return iso(row.city_time);
  const realSeconds = (new Date(row.now).getTime() - new Date(row.received_at).getTime()) / 1000;
  const time = new Date(row.city_time).getTime() + (realSeconds / row.seconds_per_minute) * 60_000;
  return new Date(row.ends_at ? Math.min(time, new Date(row.ends_at).getTime()) : time).toISOString();
}

function toRecord(row: Row): CaseRecord {
  return {
    id: Number(row.id), runId: Number(row.run_id), run: row.city_run_id, kind: row.kind, summary: row.summary, status: row.status, outcome: row.outcome,
    cityCaseId: row.city_case_id, payments: row.payments, trail: row.trail, facts: row.facts ?? [], judgement: row.judgement, unsure: row.unsure,
    messageToCaller: row.message_to_caller, reportToBank: row.report_to_bank, linkedCases: row.linked_cases, banks: row.banks,
    freezes: row.run_status === 'ENDED' ? row.freezes.map(afterTheRun) : row.freezes, messages: row.messages, costUsd: Number(row.cost), lastChange: iso(row.last_change),
  };
}

/** The city's rule: a freeze that is still temporary or under review when the run ends doesn't count. */
function afterTheRun(freeze: CaseRecord['freezes'][number]): CaseRecord['freezes'][number] {
  const counts = freeze.status === 'RELEASED' || (freeze.kind === 'PERMANENT' && freeze.status === 'ACTIVE');
  return counts ? freeze : { ...freeze, status: 'LAPSED' };
}

export function toStep(row: Row): StepRecord {
  return {
    id: Number(row.id), messageId: row.message_id, messageBank: row.bank, actor: row.actor, title: row.title, result: row.result, reason: row.reason,
    evidence: row.evidence, documents: row.documents, failed: row.failed, at: iso(row.city_time),
  };
}

export function iso(time: Date | string | null): string | null {
  return time === null || time === undefined ? null : new Date(time).toISOString();
}
