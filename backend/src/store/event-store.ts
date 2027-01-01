import type { BankJoined, CityEvent } from '../city/types.ts';
import { redactPhones } from '../privacy/redact.ts';
import type { Database } from './database.ts';

export interface Run {
  id: number;
  cityRunId: string;
  status: 'JOINING' | 'RUNNING' | 'ENDED';
}

/** Saves runs and events, so that nothing is lost when the backend restarts. */
export class EventStore {
  private readonly db: Database;
  private readonly cityUrl: string;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(db: Database, cityUrl: string) {
    this.db = db;
    this.cityUrl = cityUrl;
  }

  /** Saves an event once and returns its run. Saves happen one at a time, so two events can't create one run twice. */
  save(event: CityEvent): Promise<Run> {
    const result = this.saving.then(() => this.saveNow(event));
    this.saving = result.catch(() => undefined);
    return result;
  }

  async nextWaiting(runId: number): Promise<CityEvent | null> {
    const rows = await this.db.query<{ payload: CityEvent }>(
      'SELECT payload FROM events WHERE run_id = $1 AND processed_at IS NULL ORDER BY n LIMIT 1', [runId]);
    return rows[0]?.payload ?? null;
  }

  async markProcessed(runId: number, n: number): Promise<void> {
    await this.db.query('UPDATE events SET processed_at = now() WHERE run_id = $1 AND n = $2', [runId, n]);
  }

  async markStarted(runId: number, endsAt: string, secondsPerMinute: number): Promise<void> {
    await this.db.query(
      `UPDATE runs SET status = 'RUNNING', ends_at = $2, seconds_per_minute = $3 WHERE id = $1`,
      [runId, endsAt, secondsPerMinute]);
  }

  async secondsPerMinute(runId: number): Promise<number> {
    const rows = await this.db.query('SELECT seconds_per_minute FROM runs WHERE id = $1', [runId]);
    return Number(rows[0]?.seconds_per_minute ?? 9);
  }

  async markEnded(runId: number): Promise<void> {
    await this.db.query(`UPDATE runs SET status = 'ENDED' WHERE id = $1`, [runId]);
  }

  /** Runs on this city that had not ended, or still have saved events or messages to work through. */
  async unfinishedRuns(): Promise<Run[]> {
    const rows = await this.db.query(
      `SELECT id, city_run_id, status FROM runs r
       WHERE city_url = $1 AND (status <> 'ENDED'
         OR EXISTS (SELECT 1 FROM events e WHERE e.run_id = r.id AND e.processed_at IS NULL)
         OR EXISTS (SELECT 1 FROM messages m WHERE m.run_id = r.id AND m.status IN ('WAITING', 'READ')))
       ORDER BY id`, [this.cityUrl]);
    return rows.map(toRun);
  }

  /** The last event number with no gap before it. Anything after it may have been missed. */
  async lastUnbrokenNumber(runId: number): Promise<number> {
    const rows = await this.db.query<{ n: number }>('SELECT n FROM events WHERE run_id = $1 ORDER BY n', [runId]);
    let last = 0;
    for (const { n } of rows) {
      if (n > last + 1) break;
      last = n;
    }
    return last;
  }

  private async saveNow(event: CityEvent): Promise<Run> {
    let run = await this.latestRun(event.run_id);
    if (!run || (event.kind === 'BANK_JOINED' && (await this.startsNewRun(run, event)))) {
      run = await this.createRun(event.run_id);
    }
    await this.db.query(
      `INSERT INTO events (run_id, n, kind, city_time, payload) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (run_id, n) DO NOTHING`,
      [run.id, event.n, event.kind, event.at, JSON.stringify(redactPhones(event))]);
    return run;
  }

  /** Tokens are new for every run, so an unknown token under a known name means the city reused the name. */
  private async startsNewRun(run: Run, event: BankJoined): Promise<boolean> {
    const rows = await this.db.query<{ token: string }>(
      `SELECT payload->>'token' AS token FROM events
       WHERE run_id = $1 AND kind = 'BANK_JOINED' AND payload->>'bank' = $2`, [run.id, event.bank]);
    if (rows.length === 0) return run.status !== 'JOINING';
    return rows.every((row) => row.token !== event.token);
  }

  private async latestRun(cityRunId: string): Promise<Run | null> {
    const rows = await this.db.query(
      'SELECT id, city_run_id, status FROM runs WHERE city_url = $1 AND city_run_id = $2 ORDER BY id DESC LIMIT 1',
      [this.cityUrl, cityRunId]);
    return rows[0] ? toRun(rows[0]) : null;
  }

  private async createRun(cityRunId: string): Promise<Run> {
    const rows = await this.db.query(
      'INSERT INTO runs (city_url, city_run_id) VALUES ($1, $2) RETURNING id, city_run_id, status',
      [this.cityUrl, cityRunId]);
    return toRun(rows[0]!);
  }
}

function toRun(row: Record<string, any>): Run {
  return { id: Number(row.id), cityRunId: row.city_run_id, status: row.status };
}
