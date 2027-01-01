import { BANK_NAMES } from '../banks.ts';
import type { Database } from '../store/database.ts';
import type { AccountStore } from './account-store.ts';
import { iso, toStep } from './case-records.ts';
import type { CaseService } from './case-service.ts';
import { toStepView } from './case-view.ts';
import type { ActivityRow, BankRow, CaseRow, CostView, Failure, Money, Overview } from './shapes.ts';
import { Visibility } from './visibility.ts';

const ADMIN = { bank: null };
const SEES_ALL = new Visibility(ADMIN, []);

export interface ActivityFilter { runId?: number; bank?: string; actor?: string; failedOnly?: boolean }

/** What the service admin sees across all banks. */
export class AdminService {
  private readonly db: Database;
  private readonly cases: CaseService;
  private readonly accounts: AccountStore;

  constructor(db: Database, cases: CaseService, accounts: AccountStore) {
    this.db = db;
    this.cases = cases;
    this.accounts = accounts;
  }

  async overview(runId?: number): Promise<Overview> {
    const runs = await this.cases.runs();
    const run = runs.find((other) => other.id === runId) ?? runs[0] ?? null;
    const live = runs.filter((other) => other.status !== 'ENDED');
    if (!run) return { run, live, cases: 0, openCases: 0, urgent: 0, money: { stolen: 0, frozen: 0, cash: 0, open: 0 }, failures: 0, costUsd: 0, questions: 0 };
    const [cases, counts] = await Promise.all([this.cases.list(ADMIN, run.id), this.db.query(
      `SELECT (SELECT count(*) FROM steps WHERE run_id = $1 AND failed) + (SELECT count(*) FROM messages WHERE run_id = $1 AND status = 'FAILED') AS failures,
         (SELECT coalesce(sum(cost_usd), 0) FROM ai_calls WHERE run_id = $1) AS cost,
         (SELECT count(*) FROM messages WHERE run_id = $1 AND case_id IS NULL) AS questions`, [run.id])]);
    return {
      run, live, cases: cases.length, openCases: cases.filter((item) => item.status === 'OPEN').length,
      urgent: cases.filter((item) => item.attention.some((reason) => reason.kind !== 'UNSURE')).length, money: totalOf(cases),
      failures: Number(counts[0]!.failures), costUsd: Number(counts[0]!.cost), questions: Number(counts[0]!.questions),
    };
  }

  async banks(): Promise<BankRow[]> {
    const [statuses, officers, runs] = await Promise.all([this.accounts.bankStatuses(), this.accounts.officers(), this.cases.runs()]);
    const run = runs.find((other) => other.status === 'RUNNING') ?? runs[0];
    const [cases, freezes, joined] = await Promise.all([
      this.cases.list(ADMIN, run?.id), this.cases.freezes(ADMIN, run?.id),
      this.db.query(`SELECT payload->>'bank' AS bank FROM events WHERE run_id = $1 AND kind = 'BANK_JOINED'`, [run?.id ?? null]),
    ]);
    return Object.keys(BANK_NAMES).map((bank) => ({
      bank, status: statuses[bank as keyof typeof statuses], officers: officers.filter((officer) => officer.bank === bank),
      openCases: cases.filter((item) => item.status === 'OPEN' && item.banks.includes(bank)).length,
      activeFreezes: freezes.filter((freeze) => freeze.bank === bank && ['ACTIVE', 'UNDER_REVIEW'].includes(freeze.status)).length,
      connected: joined.some((row) => row.bank === bank),
    }));
  }

  async activity({ runId, bank, actor, failedOnly }: ActivityFilter): Promise<ActivityRow[]> {
    const rows = await this.db.query(
      `SELECT s.*, m.bank, m.case_id, r.city_run_id FROM steps s JOIN messages m ON m.run_id = s.run_id AND m.message_id = s.message_id JOIN runs r ON r.id = s.run_id
       WHERE ($1::bigint IS NULL OR s.run_id = $1) AND ($2::text IS NULL OR m.bank = $2) AND ($3::text IS NULL OR s.actor = $3) AND (NOT $4::boolean OR s.failed)
       ORDER BY s.id DESC LIMIT 100`, [runId ?? null, bank ?? null, actor ?? null, failedOnly ?? false]);
    return rows.map((row) => ({ ...toStepView(toStep(row), SEES_ALL), bank: row.bank, caseId: row.case_id && Number(row.case_id), run: row.city_run_id }));
  }

  /** Everything that went wrong, with what the system did about it. */
  async failures(runId?: number): Promise<Failure[]> {
    const run = runId ?? null;
    const [steps, messages, calls] = await Promise.all([
      this.db.query(`SELECT s.*, m.case_id, r.city_run_id FROM steps s JOIN messages m ON m.run_id = s.run_id AND m.message_id = s.message_id JOIN runs r ON r.id = s.run_id
        WHERE s.failed AND ($1::bigint IS NULL OR s.run_id = $1) ORDER BY s.id DESC LIMIT 60`, [run]),
      this.db.query(`SELECT m.message_id, m.case_id, r.city_run_id, r.created_at FROM messages m JOIN runs r ON r.id = m.run_id
        WHERE m.status = 'FAILED' AND ($1::bigint IS NULL OR m.run_id = $1) ORDER BY m.run_id DESC LIMIT 40`, [run]),
      this.db.query(`SELECT a.at, a.task, a.model, a.problems, a.answer = '' AS is_silent, m.case_id, r.city_run_id FROM ai_calls a LEFT JOIN messages m ON m.run_id = a.run_id AND m.message_id = a.message_id
        LEFT JOIN runs r ON r.id = a.run_id WHERE jsonb_array_length(a.problems) > 0 AND ($1::bigint IS NULL OR a.run_id = $1) ORDER BY a.id DESC LIMIT 40`, [run]),
    ]);
    const caseId = (row: { case_id?: unknown }) => (row.case_id ? Number(row.case_id) : null);
    return [
      ...steps.map((row): Failure => ({ at: iso(row.at)!, run: row.city_run_id, caseId: caseId(row), kind: 'STEP', what: row.title, why: row.reason ?? row.result, next: row.reason ? row.result : 'The next steps of the case show what happened' })),
      ...messages.map((row): Failure => ({ at: iso(row.created_at)!, run: row.city_run_id, caseId: caseId(row), kind: 'MESSAGE', what: `Message ${row.message_id} was not finished`, why: 'See its failed steps', next: 'A person must look at it' })),
      ...calls.map((row): Failure => ({ at: iso(row.at)!, run: row.city_run_id, caseId: caseId(row), kind: 'AI', why: row.problems.join('. '),
        what: `${row.model} ${row.is_silent ? 'did not answer' : 'gave a wrong answer'} (${row.task})`,
        next: row.is_silent ? 'The system moved on to the next key or model' : 'Our check rejected it, and the AI was asked again with the mistakes listed' })),
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }

  /** The parts add up to the total: cases, messages without a case, and work that is shared by all runs. */
  async costs(runId?: number): Promise<CostView> {
    const run = runId ?? null;
    const calls = `FROM ai_calls a LEFT JOIN messages m ON m.run_id = a.run_id AND m.message_id = a.message_id WHERE ($1::bigint IS NULL OR a.run_id = $1)`;
    const group = (column: string) => this.db.query(`SELECT ${column} AS name, sum(a.cost_usd) AS cost, count(*) AS calls ${calls} GROUP BY 1 ORDER BY 2 DESC`, [run]);
    const [totals, perCase, byTask, byModel, cases] = await Promise.all([
      this.db.query(`SELECT coalesce(sum(a.cost_usd), 0) AS total, count(*) AS calls, coalesce(sum(a.cost_usd) FILTER (WHERE a.run_id IS NULL), 0) AS preparation,
        coalesce(sum(a.cost_usd) FILTER (WHERE a.run_id IS NOT NULL AND m.case_id IS NULL), 0) AS without_case ${calls}`, [run]),
      this.db.query(`SELECT m.case_id, sum(a.cost_usd) AS cost, count(*) AS calls ${calls} AND m.case_id IS NOT NULL GROUP BY 1 ORDER BY 1 DESC`, [run]),
      group('a.task'), group('a.model'), this.cases.list(ADMIN, runId),
    ]);
    const named = (row: { name?: string; cost?: unknown; calls?: unknown }) => ({ name: row.name!, cost: Number(row.cost), calls: Number(row.calls) });
    return {
      total: Number(totals[0]!.total), calls: Number(totals[0]!.calls), preparation: Number(totals[0]!.preparation), withoutCase: Number(totals[0]!.without_case),
      byTask: byTask.map(named), byModel: byModel.map(named),
      cases: perCase.map((row) => {
        const found = cases.find((item) => item.id === Number(row.case_id));
        return { id: Number(row.case_id), run: found?.run ?? '', headline: found?.headline ?? 'An older case', cost: Number(row.cost), calls: Number(row.calls) };
      }),
    };
  }
}

function totalOf(cases: CaseRow[]): Money {
  const total = { stolen: 0, frozen: 0, cash: 0, open: 0 };
  for (const { money } of cases) for (const key of Object.keys(total) as (keyof Money)[]) total[key] += money[key];
  return total;
}
