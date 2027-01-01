import { randomUUID } from 'node:crypto';
import { CityError, UnknownOutcomeError, type CityClient } from '../city/client.ts';
import type { ActionBody, ActionResult, FreezeRequest } from '../city/records.ts';
import { redactPhones } from '../privacy/redact.ts';
import type { RunContext } from '../runs/run-context.ts';
import type { Database } from '../store/database.ts';

const BANK_DOWN_RETRY_MINUTES = 1;
/** The result normally arrives as an event. If it is this late, we ask for it. */
const LATE_RESULT_MINUTES = 0.5;

export interface CaseRef {
  id: number;
  cityCaseId: string;
  /** Told when a bank gives no clear answer, so that the officer can see it in the case. */
  onTrouble?: (trouble: Trouble) => Promise<void>;
}

export interface Trouble {
  title: string;
  reason: string;
  next: string;
}

/** The run ended, so nothing more can be done in it. */
export class RunOverError extends Error {}

interface SavedAction {
  id: string;
  body: ActionBody;
  city_action_id: string | null;
  ready_at: Date | null;
  result: ActionResult | null;
}

/**
 * Carries out actions so that a crash can't lose or repeat one. Each is saved under a name before it is sent.
 * After a restart the same work asks for the same name, and gets the saved result or goes on waiting for it.
 */
export class ActionRunner {
  private readonly db: Database;
  private readonly city: CityClient;

  constructor(db: Database, city: CityClient) {
    this.db = db;
    this.city = city;
  }

  async perform<T extends ActionResult>(context: RunContext, target: CaseRef, name: string, body: ActionBody): Promise<T> {
    const saved = await this.findOrSave(context, target, name, body);
    if (saved.result) return saved.result as T;
    if (!saved.city_action_id) {
      const known = await this.send(context, target, saved.id, saved.body);
      if (known) return known as T;
    }
    return (await this.waitForResult(context, saved.id)) as T;
  }

  /** Actions of a case whose name starts with `prefix`, oldest first. */
  async history(caseId: number, prefix: string): Promise<{ name: string; body: ActionBody; result: ActionResult | null }[]> {
    return this.db.query('SELECT name, body, result FROM actions WHERE case_id = $1 AND starts_with(name, $2) ORDER BY created_at, name',
      [caseId, prefix]);
  }

  /** Called for each ACTION_RESULT event. */
  async saveResult(runId: number, cityActionId: string, result: unknown): Promise<void> {
    await this.db.query('UPDATE actions SET result = $3 WHERE run_id = $1 AND city_action_id = $2 AND result IS NULL',
      [runId, cityActionId, JSON.stringify(redactPhones(result))]);
  }

  private async findOrSave(context: RunContext, target: CaseRef, name: string, body: ActionBody): Promise<SavedAction> {
    await this.db.query(
      'INSERT INTO actions (id, run_id, case_id, name, body) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (case_id, name) DO NOTHING',
      [randomUUID(), context.run.id, target.id, name, JSON.stringify(body)]);
    return this.load('case_id = $1 AND name = $2', [target.id, name]);
  }

  /** Sends until the bank takes it. Returns a result only when the bank's own list already shows one. */
  private async send(context: RunContext, target: CaseRef, id: string, body: ActionBody): Promise<ActionResult | null> {
    for (;;) {
      try {
        const started = await this.city.startAction(context.run.cityRunId, target.cityCaseId, body, id);
        await this.db.query('UPDATE actions SET city_action_id = $2, ready_at = $3 WHERE id = $1', [id, started.action_id, started.ready_at]);
        return null;
      } catch (error) {
        if (error instanceof CityError && ['RUN_FINISHED', 'CASE_CLOSED'].includes(error.code)) throw new RunOverError(error.code);
        const mayHaveWorked = error instanceof UnknownOutcomeError || (error instanceof CityError && error.status === 504);
        if (!mayHaveWorked && !(error instanceof CityError && error.status === 503)) throw error;
        console.error(`Run ${context.run.cityRunId}: ${body.type} got no clear answer: ${(error as Error).message}`);
        await target.onTrouble?.(describeTrouble(body, mayHaveWorked));
        if (mayHaveWorked && body.type === 'REQUEST_FREEZE') {
          const found = await this.findAtBank(context, target, body);
          if (found) {
            await this.db.query('UPDATE actions SET result = $2 WHERE id = $1', [id, JSON.stringify(found)]);
            return found;
          }
        } else {
          await context.news.wait(context.clock.realMs(BANK_DOWN_RETRY_MINUTES));
        }
        if (context.clock.minutesLeft() <= 0) throw new RunOverError('RUN_FINISHED');
      }
    }
  }

  /** After a timeout: did the bank receive our freeze request? Asking twice could freeze twice. */
  private async findAtBank(context: RunContext, target: CaseRef, body: ActionBody & { type: 'REQUEST_FREEZE' }): Promise<ActionResult | null> {
    for (;;) {
      const { requests } = await this.perform<{ requests: FreezeRequest[] }>(context, target, `list ${randomUUID()}`, { type: 'LIST_REQUESTS' });
      const taken = await this.db.query<{ freeze_id: string }>('SELECT freeze_id FROM freezes WHERE case_id = $1', [target.id]);
      const ours = requests.filter((request) => request.account_id === body.account_id && request.amount === body.amount
        && request.basis === body.basis && !taken.some((row) => row.freeze_id === request.freeze_id)).at(-1);
      if (!ours) return null;
      if (ours.status !== 'PENDING') return ours as ActionResult;
      await context.news.wait(context.clock.realMs(1));
    }
  }

  private async waitForResult(context: RunContext, id: string): Promise<ActionResult> {
    for (;;) {
      const action = await this.load('id = $1', [id]);
      if (action.result) return action.result;
      const minutes = context.clock.minutesUntil(new Date(action.ready_at!));
      if (minutes < -LATE_RESULT_MINUTES) {
        const current = await this.city.readAction(context.run.cityRunId, action.city_action_id!);
        if (current.result) {
          await this.db.query('UPDATE actions SET result = $2 WHERE id = $1', [id, JSON.stringify(redactPhones(current.result))]);
          return current.result;
        }
        if (context.clock.minutesLeft() <= 0) throw new RunOverError('RUN_FINISHED');
      }
      await context.news.wait(Math.max(300, context.clock.realMs(Math.max(minutes, 0) + LATE_RESULT_MINUTES) + 100));
    }
  }

  private async load(where: string, params: unknown[]): Promise<SavedAction> {
    return (await this.db.query<SavedAction>(`SELECT id, body, city_action_id, ready_at, result FROM actions WHERE ${where}`, params))[0]!;
  }
}

function describeTrouble(body: ActionBody, mayHaveWorked: boolean): Trouble {
  const title = `The bank did not answer: ${body.type.toLowerCase().replaceAll('_', ' ')}${'account_id' in body ? ` for ${body.account_id}` : ''}`;
  if (!mayHaveWorked) return { title, reason: 'The bank is down, so the request did not happen', next: 'Waiting a minute, then sending the same request again' };
  if (body.type !== 'REQUEST_FREEZE') return { title, reason: 'We can not know whether it worked', next: 'Sending it again with the same key, which the city counts only once' };
  return { title, reason: 'The freeze may or may not have worked', next: "Checking the bank's own list first, so the money is never frozen twice" };
}
