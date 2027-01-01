import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CaseWork } from '../src/cases/case-work.ts';
import { mayActFor } from '../src/cases/identity-check.ts';
import type { AccountRecord } from '../src/investigation/bank-records.ts';
import { CityClock } from '../src/runs/city-clock.ts';

const NOW = '2027-01-01T23:00:00+06:00';

interface Caller { owns?: boolean; code?: string; knowsPayment?: boolean; simChanged?: string | null }

/** A made-up caller who writes about account NB-1. The right code is 4821. */
async function check({ owns = false, code = '4821', knowsPayment = true, simChanged = null }: Caller) {
  const steps: string[] = [];
  const work = {
    runId: 1, context: { clock: new CityClock(NOW, '2027-01-02T00:00:00+06:00', 9) },
    message: { id: 'M-1', customer: { accounts: [owns ? 'NB-1' : 'BC-9'] } },
    act: async () => ({ phone: '01XXX-111111', code: '4821' }),
    ask: async (info: string) => ({ status: 'AVAILABLE', text: info === 'ONE_TIME_CODE' ? `code ta ${code}` : 'kalke 500 taka dokane' }),
    step: async (step: object) => void steps.push(JSON.stringify(step)),
    tools: { ai: { ask: async () => ({ matchingPayments: knowsPayment ? ['TX-1'] : [], contradictions: [] }) } },
  } as unknown as CaseWork;
  const record = { account: { account_id: 'NB-1', view: 'FULL', sim_changed: simChanged }, transfers: [] } as unknown as AccountRecord;
  return { passed: await mayActFor(work, record), steps };
}

test('the owner passes, and a stranger needs both the code and knowledge of the account', async () => {
  assert.equal((await check({ owns: true, code: '', knowsPayment: false })).passed, true);
  assert.equal((await check({})).passed, true);
  assert.equal((await check({ code: '1111' })).passed, false);
  assert.equal((await check({ knowsPayment: false })).passed, false);
});

test('a correct code proves nothing when the SIM was changed in the last 72 hours', async () => {
  assert.equal((await check({ simChanged: '2026-12-31T10:00:00+06:00' })).passed, false);
  assert.equal((await check({ simChanged: '2026-12-20T10:00:00+06:00' })).passed, true);
});

test('the one-time code is never written in our records', async () => {
  assert.ok(!(await check({})).steps.join().includes('4821'));
});
