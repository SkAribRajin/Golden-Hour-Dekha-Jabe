import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRunner } from '../src/actions/action-runner.ts';
import { AiUnavailableError } from '../src/ai/ai-client.ts';
import type { Tools } from '../src/cases/case-work.ts';
import { CaseDesk } from '../src/cases/case-desk.ts';
import { CityClock } from '../src/runs/city-clock.ts';
import { Signal } from '../src/runs/signal.ts';
import { CaseStore } from '../src/store/case-store.ts';
import { CorrectionStore } from '../src/store/correction-store.ts';
import { openDatabase } from '../src/store/database.ts';
import { EventStore } from '../src/store/event-store.ts';
import { FreezeStore } from '../src/store/freeze-store.ts';

const START = '2027-01-01T23:00:00+06:00';
const PAYMENT = { ref: 'TX-1', at: START, amount: 9_000, memo: '', from_account: 'BC-1', from_bank: 'BCB', to_account: 'NB-7', to_bank: 'NEON' };
const OLD_FREEZE = { freeze_id: 'FZ-9', account_id: 'NB-7', amount: 9_000, kind: 'PERMANENT', basis: 'NB-M03', status: 'ACTIVE' };
const RULE = { basis: 'NB-M03', kind: 'PERMANENT', proof: ['TRACE'], policeReportAbove: null, approvalAbove: null, maxPerRequest: null, oneRequestPerAccount: false,
  lastsMinutes: null, confirmPoliceReportAbove: null, nightChannel: null, quotes: ['-'] };
const CARD = { freezeRules: [RULE], usualActivity: [], releaseConditions: [], releaseProof: [], releaseBasis: 'NB-M03', usualActivityBasis: null };
const THEFT = { verdict: 'THEFT', reason: 'tricked', facts: ['F1'], unsureAbout: [],
  accounts: [{ accountId: 'NB-7', role: 'HOLDS_STOLEN_MONEY', confidence: 90, reason: 'r', facts: ['F1', 'F2'] }] };

const silent = () => new Promise<never>(() => {});
const down = async () => { throw new AiUnavailableError('No AI model answered'); };

/** Plays one message in a run of 40 city minutes, with an AI that can read the message but then behaves as `judge` says. */
async function play(request: 'REPORT_THEFT' | 'RELEASE_FREEZE', judge: (time: number) => Promise<object>) {
  const db = await openDatabase(null);
  const run = await new EventStore(db, 'http://city').save({ run_id: 'R-1', n: 1, at: START, kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const clock = new CityClock(START, '2027-01-01T23:40:00+06:00', 0.1);
  const news = new Signal();
  const freezes: object[] = request === 'RELEASE_FREEZE' ? [OLD_FREEZE] : [];
  const closed: { outcome: string; minutesLeft: number }[] = [];
  const results = new Map<string, object>();
  const city = {
    openCase: async () => 'K-1', reply: async () => {}, readTransfer: async () => PAYMENT,
    readAccount: async (_run: string, id: string) => ({ account_id: id, view: 'FULL', bank: 'NEON', type: 'PERSONAL', opened: '2025-01-01', balance: 20_000, monthly: [],
      phone: '', sim_changed: null, customer_id: '', owner: '', freezes }),
    readAccountTransfers: async (_run: string, id: string) => [{ ...PAYMENT, dir: id === 'NB-7' ? 'IN' : 'OUT', other: id === 'NB-7' ? 'BC-1' : 'NB-7', other_bank: 'X' }],
    startAction: async (_run: string, _case: string, body: { type: string }, key: string) => {
      if (body.type === 'REQUEST_FREEZE') freezes.push({ ...OLD_FREEZE, freeze_id: 'FZ-1' });
      results.set(key, body.type === 'REQUEST_FREEZE' ? { status: 'ACCEPTED', kind: 'PERMANENT', freeze_id: 'FZ-1' } : { status: 'AVAILABLE', text: 'they asked for my code', evidence_id: 'ST-1' });
      return { action_id: key, ready_at: clock.now().toISOString() };
    },
    readAction: async (_run: string, id: string) => ({ result: results.get(id) }),
    readFreeze: async () => freezes.at(-1),
    closeCase: async (_run: string, _case: string, { outcome }: { outcome: string }) => { closed.push({ outcome, minutesLeft: clock.minutesLeft() }); },
  };
  let judged = 0;
  const ai = { ask: async ({ task }: { task: string }) => {
    if (task === 'read message') {
      return { language: 'ENGLISH', request, summary: 's', method: 'm', reportedPayments: request === 'REPORT_THEFT' ? ['TX-1'] : [], claimedAmount: 9_000, aboutAccounts: [],
        forSomeoneElse: false, sameMatterAs: null, fromFiles: [], unsureAbout: [] };
    }
    return task.startsWith('judge') ? judge(++judged) : down();
  } };
  const tools = { cases: new CaseStore(db), corrections: new CorrectionStore(db), freezes: new FreezeStore(db), actions: new ActionRunner(db, city as never), city, ai,
    rules: { forBank: async () => CARD } } as unknown as Tools;
  const desk = new CaseDesk(tools, { for: async () => ({ run, clock, news }) } as never);
  await desk.receive(run, { run_id: 'R-1', n: 2, at: START, kind: 'MESSAGE', id: 'M-1', bank: 'BCB', text: 'help', transfer_ref: null, attachments: [],
    customer: { id: 'C', name: 'Test', accounts: [request === 'REPORT_THEFT' ? 'BC-1' : 'NB-7'] } } as never);
  await new Promise((resolve) => setTimeout(resolve, clock.realMs(clock.minutesLeft()) + 300));
  return { closed, freezes };
}

const options = { concurrency: true, timeout: 20_000 };
test('every case is closed once and in time', options, async (t) => {
  const check = (name: string, request: 'REPORT_THEFT' | 'RELEASE_FREEZE', judge: (time: number) => Promise<object>, outcome: string, frozen: number) => t.test(name, async () => {
    const { closed, freezes } = await play(request, judge);
    assert.deepEqual(closed.map((one) => one.outcome), [outcome]);
    assert.ok(closed[0]!.minutesLeft > 0);
    assert.equal(freezes.length, frozen);
  });
  await Promise.all([
    check('theft: the AI goes silent after its first decision', 'REPORT_THEFT', async (time) => (time === 1 ? THEFT : silent()), 'RECOVERED', 1),
    check('theft: the AI never answers', 'REPORT_THEFT', silent, 'REJECTED', 0),
    check('theft: every AI is down all night', 'REPORT_THEFT', down, 'REJECTED', 0),
    check('release: the AI never answers', 'RELEASE_FREEZE', silent, 'RELEASE_REFUSED', 1),
    check('release: every AI is down all night', 'RELEASE_FREEZE', down, 'RELEASE_REFUSED', 1),
  ]);
});
