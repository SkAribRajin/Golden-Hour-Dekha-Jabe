import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRunner } from '../src/actions/action-runner.ts';
import { CityError, UnknownOutcomeError, type CityClient } from '../src/city/client.ts';
import type { ActionBody } from '../src/city/records.ts';
import type { RunContext } from '../src/runs/run-context.ts';
import { CityClock } from '../src/runs/city-clock.ts';
import { Signal } from '../src/runs/signal.ts';
import { openDatabase } from '../src/store/database.ts';
import { EventStore } from '../src/store/event-store.ts';
import { CaseStore } from '../src/store/case-store.ts';

const FREEZE: ActionBody = { type: 'REQUEST_FREEZE', account_id: 'NB-1', amount: 500, basis: 'DOC', evidence: ['TX-1'] };
const FROZEN = { status: 'ACCEPTED', freeze_id: 'F-1' };

async function setUp(city: Partial<CityClient>) {
  const db = await openDatabase(null);
  const run = await new EventStore(db, 'http://city').save({ run_id: 'R-1', n: 1, at: '2027-01-01T23:00:00+06:00', kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const caseId = await new CaseStore(db).openCase(run.id, 'REPORT_THEFT', 'test', []);
  const context: RunContext = { run, news: new Signal(), clock: new CityClock('2027-01-01T23:00:00+06:00', '2027-01-01T23:55:00+06:00', 0.05) };
  return { db, context, target: { id: caseId, cityCaseId: 'K-1' }, runner: new ActionRunner(db, city as CityClient) };
}

test('after a timeout we look at the bank\'s list, and never freeze the same money twice', async () => {
  const sent: string[] = [];
  const { runner, context, target } = await setUp({
    startAction: async (_run, _case, body) => {
      sent.push(body.type);
      if (body.type === 'REQUEST_FREEZE') throw new UnknownOutcomeError('no answer');
      return { action_id: 'A-2', ready_at: '2027-01-01T23:00:01+06:00' } as never;
    },
    readAction: async () => ({ result: { requests: [{ account_id: 'NB-1', amount: 500, basis: 'DOC', ...FROZEN }] } }) as never,
  });
  const troubles: string[] = [];
  const result = await runner.perform(context, { ...target, onTrouble: async (trouble) => void troubles.push(trouble.reason) }, 'freeze NB-1 #1', FREEZE);
  assert.deepEqual(troubles, ['The freeze may or may not have worked'], 'the officer sees what failed');
  assert.equal((result as typeof FROZEN).freeze_id, 'F-1');
  assert.deepEqual(sent, ['REQUEST_FREEZE', 'LIST_REQUESTS']);
});

test('a bank that is down is asked again, with the same key', async () => {
  const keys: string[] = [];
  const { runner, context, target } = await setUp({
    startAction: async (_run, _case, _body, key) => {
      keys.push(key);
      if (keys.length === 1) throw new CityError(503, 'BANK_UNAVAILABLE', 'down');
      return { action_id: 'A-1', ready_at: '2027-01-01T23:00:01+06:00' } as never;
    },
    readAction: async () => ({ result: FROZEN }) as never,
  });
  await runner.perform(context, target, 'freeze NB-1 #1', FREEZE);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
});

test('after a restart a finished action is not sent again', async () => {
  let sent = 0;
  const city: Partial<CityClient> = {
    startAction: async () => { sent++; return { action_id: 'A-1', ready_at: '2027-01-01T23:00:01+06:00' } as never; },
    readAction: async () => ({ result: FROZEN }) as never,
  };
  const { db, runner, context, target } = await setUp(city);
  await runner.perform(context, target, 'freeze NB-1 #1', FREEZE);
  const again = await new ActionRunner(db, city as CityClient).perform(context, target, 'freeze NB-1 #1', FREEZE);
  assert.deepEqual([(again as typeof FROZEN).freeze_id, sent], ['F-1', 1]);
});
