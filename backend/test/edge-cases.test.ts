import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRunner } from '../src/actions/action-runner.ts';
import { CaseDesk } from '../src/cases/case-desk.ts';
import type { Tools } from '../src/cases/case-work.ts';
import { CityError, type CityClient } from '../src/city/client.ts';
import type { ActionBody } from '../src/city/records.ts';
import type { CityEvent } from '../src/city/types.ts';
import { problemsWithCard } from '../src/documents/rule-cards.ts';
import { EventProcessor } from '../src/events/processor.ts';
import type { BankRecords } from '../src/investigation/bank-records.ts';
import { followMoney } from '../src/investigation/money-trail.ts';
import { CaseRecords } from '../src/portal/case-records.ts';
import { redactPhones } from '../src/privacy/redact.ts';
import { CityClock } from '../src/runs/city-clock.ts';
import { Signal } from '../src/runs/signal.ts';
import { CaseStore } from '../src/store/case-store.ts';
import { CorrectionStore } from '../src/store/correction-store.ts';
import { openDatabase } from '../src/store/database.ts';
import { EventStore } from '../src/store/event-store.ts';
import { FreezeStore } from '../src/store/freeze-store.ts';

const START = '2027-01-01T23:00:00+06:00';
const PAYMENT = { ref: 'TX-1', at: START, amount: 9_000, memo: '', from_account: 'BC-1', from_bank: 'BCB', to_account: 'NB-7', to_bank: 'NEON' };
const RULE = { basis: 'NB-M03', kind: 'PERMANENT', proof: ['TRACE'], policeReportAbove: null, approvalAbove: null, maxPerRequest: null, oneRequestPerAccount: false,
  lastsMinutes: null, confirmPoliceReportAbove: null, nightChannel: null, quotes: ['-'] };
const CARD = { freezeRules: [RULE], usualActivity: [], releaseConditions: [], releaseProof: [], releaseBasis: 'NB-M03', usualActivityBasis: null };
const message = (id: string, n: number) => ({ run_id: 'R-1', n, at: START, kind: 'MESSAGE', id, bank: 'BCB', text: 'help', transfer_ref: null, attachments: [],
  customer: { id, name: 'Test', accounts: ['BC-1'] } }) as never;

/** One theft in a run of 50 city minutes. `onClose` runs when the city has closed the case. */
async function playTheft(onClose: (tools: Tools, runId: number, news: Signal) => Promise<void> = async () => {}, judge: (time: number) => object = () => ({})) {
  const db = await openDatabase(null);
  const run = await new EventStore(db, 'http://city').save({ run_id: 'R-1', n: 1, at: START, kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const clock = new CityClock(START, '2027-01-01T23:50:00+06:00', 0.1);
  const news = new Signal();
  const actions: ActionBody[] = [];
  const results = new Map<string, object>();
  const freeze = { freeze_id: 'FZ-1', account_id: 'NB-7', amount: 9_000, kind: 'PERMANENT', basis: 'NB-M03', status: 'ACTIVE' };
  const city = {
    openCase: async () => 'K-1', reply: async () => {}, readTransfer: async () => PAYMENT, readFreeze: async () => freeze,
    readAccount: async (_run: string, id: string) => ({ account_id: id, view: 'FULL', bank: 'NEON', type: 'PERSONAL', opened: '2025-01-01', balance: 20_000, monthly: [],
      phone: '', sim_changed: null, customer_id: '', owner: '', freezes: [] }),
    readAccountTransfers: async (_run: string, id: string) => [{ ...PAYMENT, dir: id === 'NB-7' ? 'IN' : 'OUT', other: id === 'NB-7' ? 'BC-1' : 'NB-7', other_bank: 'X' }],
    startAction: async (_run: string, _case: string, body: ActionBody, key: string) => {
      actions.push(body);
      results.set(key, body.type === 'REQUEST_FREEZE' ? { status: 'ACCEPTED', kind: 'PERMANENT', freeze_id: 'FZ-1' }
        : body.type === 'CONFIRM_FREEZE' ? { status: 'ACCEPTED' } : { status: 'AVAILABLE', text: 'they asked for my code', evidence_id: 'ST-1' });
      return { action_id: key, ready_at: clock.now().toISOString() };
    },
    readAction: async (_run: string, id: string) => ({ result: results.get(id) }),
    closeCase: async () => onClose(tools, run.id, news),
  };
  let judged = 0;
  const ai = { ask: async ({ task }: { task: string }) => {
    if (task === 'read message') {
      return { language: 'ENGLISH', request: 'REPORT_THEFT', summary: 's', method: 'm', reportedPayments: ['TX-1'], claimedAmount: 9_000, aboutAccounts: [],
        forSomeoneElse: false, sameMatterAs: null, fromFiles: [], unsureAbout: [] };
    }
    if (task === 'write closing') return { messageToCaller: 'done', reportToBank: 'done' };
    return { verdict: 'THEFT', reason: 'tricked', facts: ['F1'], unsureAbout: [],
      accounts: [{ accountId: 'NB-7', role: 'HOLDS_STOLEN_MONEY', confidence: 90, reason: 'r', facts: ['F1', 'F2'] }], ...judge(++judged) };
  } };
  const tools = { cases: new CaseStore(db), corrections: new CorrectionStore(db), freezes: new FreezeStore(db), actions: new ActionRunner(db, city as never), city, ai,
    rules: { forBank: async () => CARD } } as unknown as Tools;
  await new CaseDesk(tools, { for: async () => ({ run, clock, news }) } as never).receive(run, message('M-1', 2));
  await new Promise((resolve) => setTimeout(resolve, clock.realMs(clock.minutesLeft()) + 200));
  return { db, actions };
}

test('an account is watched for 5 to 30 minutes at a time, and again before the watch ends', async () => {
  const { actions } = await playTheft();
  const minutes = actions.flatMap((body) => (body.type === 'WATCH_ACCOUNT' ? [body.minutes] : []));
  assert.ok(minutes.length >= 2 && minutes.length <= 3, `${minutes.length} watches`);
  assert.ok(minutes.every((length) => length >= 5 && length <= 30), minutes.join());
});

test('a rule that changes after we closed the case is still met', async () => {
  const { db, actions } = await playTheft(async (tools, runId, news) => {
    setTimeout(async () => {
      await tools.freezes.setStatus(runId, ['FZ-1'], 'UNDER_REVIEW');
      news.notify();
    }, 30);
  });
  assert.equal(actions.filter((body) => body.type === 'CONFIRM_FREEZE').length, 1);
  const [saved] = await db.query(`SELECT f.status, c.status AS case_status, m.status AS message_status FROM freezes f JOIN cases c ON c.id = f.case_id JOIN messages m ON m.case_id = c.id`);
  assert.deepEqual(saved, { status: 'ACTIVE', case_status: 'CLOSED', message_status: 'DONE' });
});

test('one doubtful answer never gives frozen money back, and a confirmed one does', async () => {
  const honest = (confidence: number) => ({ accounts: [{ accountId: 'NB-7', role: 'HONEST', confidence, reason: 'r', facts: ['F1', 'F2'] }] });
  const releases = async (judge: (time: number) => object) => (await playTheft(undefined, judge)).actions.filter((body) => body.type === 'RELEASE_FREEZE').length;
  const noTheft = { verdict: 'NOT_THEFT', accounts: [] };
  assert.deepEqual(await Promise.all([
    releases((time) => (time === 1 ? {} : honest(70))),
    releases((time) => (time === 2 ? honest(95) : {})),
    releases((time) => (time === 2 ? noTheft : {})),
    releases((time) => (time === 1 ? {} : honest(95))),
    releases((time) => (time === 1 ? {} : noTheft)),
  ]), [0, 0, 0, 1, 1]);
});

test('a second caller whose case closes at that moment still gets an answer, in one case of their own', async () => {
  const db = await openDatabase(null);
  const run = await new EventStore(db, 'http://city').save({ run_id: 'R-1', n: 1, at: START, kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const cases = new CaseStore(db);
  const first = await cases.openCase(run.id, 'REPORT_THEFT', 'first', ['TX-1']);
  await cases.saveCityCaseId(first, 'K-1');
  const closed: string[] = [];
  const city = { addMessage: async () => { throw new CityError(409, 'CASE_CLOSED', 'This case is closed.'); }, openCase: async () => 'K-2', readTransfer: async () => PAYMENT,
    readAccount: async () => { throw new CityError(404, 'ACCOUNT_NOT_FOUND', ''); }, readAccountTransfers: async () => [],
    closeCase: async (_run: string, id: string, { outcome }: { outcome: string }) => void closed.push(`${id} ${outcome}`) };
  const ai = { ask: async ({ task }: { task: string }) => (task === 'read message'
    ? { language: 'ENGLISH', request: 'REPORT_THEFT', summary: 's', method: 'm', reportedPayments: [], claimedAmount: null, aboutAccounts: [], forSomeoneElse: true, sameMatterAs: first, fromFiles: [], unsureAbout: [] }
    : { messageToCaller: 'done', reportToBank: 'done' }) };
  const clock = new CityClock(START, '2027-01-01T23:50:00+06:00', 0.1);
  await new CaseDesk({ cases, city, ai } as unknown as Tools, { for: async () => ({ run, clock, news: new Signal() }) } as never).receive(run, message('M-2', 2));
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.deepEqual(closed, ['K-2 DUPLICATE']);
  assert.equal((await db.query('SELECT 1 FROM cases')).length, 2);
});

test('an event we do not understand does not hide the ones after it', async () => {
  const store = new EventStore(await openDatabase(null), 'http://city');
  const run = await store.save({ run_id: 'R-1', n: 1, at: START, kind: 'BANK_JOINED', bank: 'BCB', token: 't' });
  const received: string[] = [];
  const city = { connectBank: async () => {}, readInbox: async () => [{ run_id: 'R-1', n: 2, at: START, kind: 'SOMETHING_NEW' }, message('M-3', 3)] };
  await new EventProcessor(store, city as unknown as CityClient, { receive: async (_run, { id }) => void received.push(id), resume: async () => {} },
    { receive: async (_run: unknown, _event: CityEvent) => {} }).recover();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(run.cityRunId, 'R-1');
  assert.deepEqual(received, ['M-3']);
});

test('money that leaves in many small payments is followed when the balance proves it', async () => {
  const out = (n: number) => ({ ref: `TX-${n + 10}`, at: `2027-01-01T23:${String(n + 10)}:00+06:00`, dir: 'OUT', amount: 800, other: 'DW-9', other_bank: 'DOEL', memo: '' });
  const follow = (balance: number) => followMoney([PAYMENT], {
    account: async (id: string) => ({ account: { account_id: id, view: 'FULL', balance }, transfers: id === 'NB-7' ? Array.from({ length: 10 }, (_, n) => out(9 - n)) : [] }),
    transfer: async () => null,
  } as unknown as BankRecords);
  const gone = await follow(1_000);
  assert.equal(gone.holders.find((holder) => holder.accountId === 'DW-9')?.received, 8_000);
  assert.deepEqual((await follow(50_000)).holders.map((holder) => holder.accountId), ['NB-7'], 'with enough left, small payments are everyday spending');
});

test('a phone number is hidden in any grouping, and dates, ids and amounts are kept', () => {
  for (const phone of ['0171-2345678', '017-12345678', '01712 34 56 78', '+880 1712-345678', '০১৭১-২৩৪৫৬৭৮', '01XXX-220871']) {
    assert.equal(redactPhones(`call ${phone} now`), 'call [phone hidden] now', phone);
  }
  for (const text of ['01-01-2027 500', '2027-01-01T23:10:00', 'TX-01712345678', '85000 Tk', '1,30,000 Tk']) assert.equal(redactPhones(text), text);
});

test('when a run has ended, a freeze that never became permanent does not count as frozen', async () => {
  const db = await openDatabase(null);
  const events = new EventStore(db, 'http://city');
  const run = await events.save({ run_id: 'R-1', n: 1, at: START, kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const caseId = await new CaseStore(db).openCase(run.id, 'REPORT_THEFT', 's', ['TX-1']);
  const freeze = { accountId: 'NB-7', bank: 'NEON', amount: 9_000, status: 'ACTIVE' as const, basis: 'NB-M03', trace: [], expiresAt: null };
  await new FreezeStore(db).save(run.id, caseId, { ...freeze, freezeId: 'FZ-1', kind: 'TEMPORARY' });
  await new FreezeStore(db).save(run.id, caseId, { ...freeze, freezeId: 'FZ-2', kind: 'PERMANENT' });
  const statuses = async () => (await new CaseRecords(db).find({ bank: null, caseId }))[0]!.freezes.map((one) => `${one.freeze_id} ${one.status}`).sort();
  assert.deepEqual(await statuses(), ['FZ-1 ACTIVE', 'FZ-2 ACTIVE']);
  await events.markEnded(run.id);
  assert.deepEqual(await statuses(), ['FZ-1 LAPSED', 'FZ-2 ACTIVE']);
});

test('an amount that needs an approval is not taken for the most a bank will freeze', () => {
  const document = { id: 'NB-M03', issuer: 'NEON', title: '', effective: '', replaces: null, body: '-' };
  const problems = (approvalAbove: number | null, maxPerRequest: number | null) =>
    problemsWithCard({ ...CARD, freezeRules: [{ ...RULE, approvalAbove, maxPerRequest }] } as never, [document]).length;
  assert.deepEqual([problems(100_000, 100_000), problems(100_000, null), problems(null, 50_000), problems(100_000, 500_000)], [1, 0, 0, 0]);
});
