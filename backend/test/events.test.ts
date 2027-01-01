import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CityClient } from '../src/city/client.ts';
import type { CityEvent } from '../src/city/types.ts';
import { EventProcessor } from '../src/events/processor.ts';
import { buildServer } from '../src/server.ts';
import { openDatabase } from '../src/store/database.ts';
import { EventStore } from '../src/store/event-store.ts';

const AT = '2027-01-01T23:00:00+06:00';
const joined = (n: number, bank: string, token: string): CityEvent =>
  ({ run_id: 'R-1', n, at: AT, kind: 'BANK_JOINED', bank, token });
const message = (n: number): CityEvent => ({
  run_id: 'R-1', n, at: AT, kind: 'MESSAGE', id: `M-${n}`, bank: 'BCB', text: 'help', transfer_ref: null, attachments: [],
  customer: { id: 'C-1', name: 'Test Customer', accounts: ['BC-1'] },
});

async function setUp(city: Partial<CityClient> = {}) {
  const db = await openDatabase(null);
  const store = new EventStore(db, 'http://city');
  const desk = { receive: async () => {}, resume: async () => {} };
  return { db, store, processor: new EventProcessor(store, city as CityClient, desk, { receive: async () => {} }) };
}

async function until(condition: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 200; i++) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('Timed out');
}

test('an event needs the right key, and a repeated event is saved once', async () => {
  const { db, store } = await setUp();
  const server = buildServer({ cityKey: 'k', saveEvent: (event) => store.save(event), wake: () => {} });
  const send = (key: string) => server.inject({
    method: 'POST', url: '/events', headers: { authorization: `Bearer ${key}` }, payload: message(1),
  });
  assert.equal((await send('wrong')).statusCode, 401);
  const answers = await Promise.all([send('k'), send('k')]);
  assert.deepEqual(answers.map((answer) => answer.statusCode), [200, 200]);
  assert.equal((await db.query('SELECT * FROM events')).length, 1);
  assert.equal((await db.query('SELECT * FROM runs')).length, 1);
});

test('a reused run name with new tokens becomes a separate run', async () => {
  const { store } = await setUp();
  const first = await store.save(joined(1, 'BCB', 'old'));
  assert.equal((await store.save(joined(2, 'NEON', 'old-2'))).id, first.id);
  assert.equal((await store.save(joined(1, 'BCB', 'old'))).id, first.id, 'a repeat stays in its run');
  assert.notEqual((await store.save(joined(1, 'BCB', 'new'))).id, first.id);
});

test('a restart fetches missed events and connects the banks', async () => {
  const connected: string[] = [];
  const asked: number[] = [];
  const { db, store, processor } = await setUp({
    connectBank: async (_run, bank) => void connected.push(bank),
    readInbox: async (_run, after) => {
      asked.push(after);
      return [joined(2, 'NEON', 't2'), message(3)];
    },
  });
  await store.save(joined(1, 'BCB', 't1'));
  await store.save(message(3));
  await processor.recover();
  await until(async () => (await db.query('SELECT 1 FROM events WHERE processed_at IS NULL')).length === 0);
  assert.deepEqual(asked, [1], 'reads from the first gap');
  assert.deepEqual(connected, ['BCB', 'NEON']);
});

test('a missed event is fetched without a restart, even when the city could not be reached at first', async () => {
  let asked = 0;
  const { db, store, processor } = await setUp({
    connectBank: async () => undefined,
    readInbox: async () => {
      if (++asked <= 2) throw new Error('no answer');
      return [message(2), message(3)];
    },
  });
  await store.save(joined(1, 'BCB', 't1'));
  await store.save(message(3));
  await processor.recover();
  const stop = processor.keepCatchingUp(20);
  // The timer alone does not keep a program running.
  const running = setInterval(() => {}, 1_000);
  await until(async () => (await db.query('SELECT 1 FROM events WHERE processed_at IS NOT NULL')).length === 3);
  clearInterval(running);
  stop();
  assert.equal((await db.query('SELECT 1 FROM events')).length, 3, 'nothing is saved twice');
});
