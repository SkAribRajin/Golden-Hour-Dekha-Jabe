import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModelPool } from '../src/ai/model-pool.ts';
import { ProviderError } from '../src/ai/providers.ts';
import type { AccountTransfer, FullAccount, Transfer } from '../src/city/records.ts';
import type { BankRecords } from '../src/investigation/bank-records.ts';
import { maySeize } from '../src/investigation/judge-theft.ts';
import { followMoney } from '../src/investigation/money-trail.ts';
import { redactPhones } from '../src/privacy/redact.ts';

const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 17, minute)).toISOString();
const out = (ref: string, minute: number, amount: number, other: string): AccountTransfer =>
  ({ ref, at: at(minute), dir: 'OUT', amount, other, other_bank: other === 'CASH' ? 'CASH' : 'BCB', memo: '' });
const transfer = (ref: string, minute: number, amount: number, from: string, to: string): Transfer =>
  ({ ref, at: at(minute), amount, memo: '', from_account: from, from_bank: 'BCB', to_account: to, to_bank: 'BCB' });

/** A small made-up bank: account id to balance and outgoing payments. */
function bank(accounts: Record<string, { balance: number; transfers: AccountTransfer[] }>): BankRecords {
  return {
    account: async (id: string) => accounts[id] && {
      account: { account_id: id, view: 'FULL', balance: accounts[id].balance } as FullAccount,
      transfers: [...accounts[id].transfers].reverse(),
    },
    transfer: async () => null,
  } as unknown as BankRecords;
}

test('stolen money is followed through a split, and everyday spending is ignored', async () => {
  const trail = await followMoney([transfer('T1', 0, 85_000, 'VICTIM', 'A')], bank({
    A: { balance: 900, transfers: [out('OLD', -5, 9_000, 'X'), out('T2', 3, 50_000, 'B'), out('T3', 4, 35_000, 'C'), out('SMALL', 5, 300, 'SHOP')] },
    B: { balance: 52_000, transfers: [] },
    C: { balance: 5_000, transfers: [out('T4', 9, 30_000, 'CASH')] },
  }));
  assert.deepEqual(trail.movements.map((m) => m.ref), ['T1', 'T2', 'T3', 'T4']);
  assert.deepEqual(Object.fromEntries(trail.holders.map((h) => [h.accountId, h.stillThere])), { A: 0, B: 50_000, C: 5_000 });
  assert.equal(trail.cashedOut, 30_000);
});

test('two thefts into one account share a single later payment without counting it twice', async () => {
  const trail = await followMoney([transfer('T1', 0, 20_000, 'V1', 'A'), transfer('T2', 1, 20_000, 'V2', 'A')], bank({
    A: { balance: 10_000, transfers: [out('T3', 5, 30_000, 'CASH')] },
  }));
  assert.equal(trail.cashedOut, 30_000);
  assert.equal(trail.holders[0]?.stillThere, 10_000);
});

test('frozen money has not left, so later payments were made with other money', async () => {
  const trail = await followMoney([transfer('T1', 0, 18_000, 'V', 'A')], bank({
    A: { balance: 20_000, transfers: [out('T2', 9, 5_000, 'CASH')] },
  }), new Map([['A', 18_000]]));
  assert.deepEqual([trail.cashedOut, trail.holders[0]?.stillThere], [0, 18_000]);
});

test('a model that hits its limit rests, and the next key or model takes over', () => {
  const pool = new ModelPool({ gemini: ['a', 'b'], claude: [], groq: ['g'] });
  const first = pool.next('quick', false, 0)!;
  const second = pool.next('quick', false, 0)!;
  assert.deepEqual([first.keyNumber, second.keyNumber], [1, 2], 'keys take turns');
  pool.rest(first, new ProviderError(429, 'limit', true), 0);
  assert.equal(pool.next('quick', false, 0)?.keyNumber, 2);
  pool.rest(second, new ProviderError(null, 'too slow'), 0);
  const backup = pool.next('careful', false, 0)!;
  assert.equal(backup.model.provider, 'groq', 'a slow model is skipped with every key');
  assert.equal(pool.next('careful', true, 0)?.model.provider, 'gemini', 'files need a model that reads them');
});

test('phone numbers are hidden, and ids and amounts are kept', () => {
  const text = 'call 01712-345678 or +8801812345678, ০১৭১২৩৪৫৬৭৮, 01XXX-130417. TX-5175341 NB-1864 130000';
  const safe = redactPhones({ text }).text;
  assert.equal(safe.match(/\[phone hidden\]/g)?.length, 4);
  assert.match(safe, /TX-5175341 NB-1864 130000/);
});

test('money is frozen only for a clear theft, a sure answer and more than one fact', () => {
  const account = { accountId: 'NB-1', role: 'HOLDS_STOLEN_MONEY' as const, confidence: 90, reason: '', facts: ['F1', 'F2'] };
  const decide = (verdict: 'THEFT' | 'NOT_THEFT' | 'UNSURE', change = {}) => maySeize({ verdict, accounts: [{ ...account, ...change }] }, 'NB-1');
  assert.equal(decide('THEFT'), true);
  assert.equal(decide('UNSURE'), false);
  assert.equal(decide('NOT_THEFT'), false);
  assert.equal(decide('THEFT', { role: 'UNSURE' }), false);
  assert.equal(decide('THEFT', { role: 'HONEST' }), false);
  assert.equal(decide('THEFT', { confidence: 69 }), false);
  assert.equal(decide('THEFT', { facts: ['F1', 'F1'] }), false);
  assert.equal(maySeize({ verdict: 'THEFT', accounts: [account] }, 'NB-2'), false);
});
