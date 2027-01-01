import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ActionRunner } from '../src/actions/action-runner.ts';
import { CaseWork, type Tools } from '../src/cases/case-work.ts';
import { TheftCase } from '../src/cases/theft-case.ts';
import type { ActionBody } from '../src/city/records.ts';
import type { RuleCard } from '../src/documents/rule-cards.ts';
import { whyAlike } from '../src/investigation/situation.ts';
import { CityClock } from '../src/runs/city-clock.ts';
import { Signal } from '../src/runs/signal.ts';
import { CaseStore } from '../src/store/case-store.ts';
import { CorrectionStore } from '../src/store/correction-store.ts';
import { openDatabase } from '../src/store/database.ts';
import { EventStore } from '../src/store/event-store.ts';
import { FreezeStore } from '../src/store/freeze-store.ts';

const START = '2027-01-01T23:00:00+06:00';
const SECONDS_PER_MINUTE = 0.1;
const PAYMENTS = {
  'TX-1': { ref: 'TX-1', at: START, amount: 9_000, memo: '', from_account: 'BC-1', from_bank: 'BCB', to_account: 'NB-7', to_bank: 'NEON' },
  'TX-2': { ref: 'TX-2', at: START, amount: 4_000, memo: '', from_account: 'DW-2', from_bank: 'DOEL', to_account: 'NB-7', to_bank: 'NEON' },
};

/** A small city: two victims paid the same NEON account. Every action works at once. */
function smallCity() {
  const results = new Map<string, object>();
  const freezes: { freeze_id: string; amount: number }[] = [];
  const start = Date.now();
  const transfersOf = (id: string) => Object.values(PAYMENTS).filter((p) => p.to_account === id || p.from_account === id).map((p) => ({
    ref: p.ref, at: p.at, amount: p.amount, memo: '', dir: p.to_account === id ? 'IN' : 'OUT', other: p.to_account === id ? p.from_account : p.to_account, other_bank: 'X' }));
  return {
    freezes,
    openCase: async (_run: string, [id]: string[]) => `K-${id}`,
    readTransfer: async (_run: string, ref: 'TX-1' | 'TX-2') => PAYMENTS[ref],
    readAccount: async (_run: string, id: string) => ({ account_id: id, view: 'FULL', bank: id.startsWith('NB') ? 'NEON' : 'BCB', type: 'PERSONAL', opened: '2025-01-01', balance: 20_000,
      monthly: [{ month: '2027-01', in: 13_000, out: 0, count: 2 }, { month: '2026-12', in: 1_000, out: 0, count: 1 }], phone: id, sim_changed: null, customer_id: '', owner: '', freezes: [] }),
    readAccountTransfers: async (_run: string, id: string) => transfersOf(id),
    startAction: async (_run: string, _case: string, body: ActionBody, key: string) => {
      if (body.type === 'REQUEST_FREEZE') freezes.push({ freeze_id: `FZ-${freezes.length + 1}`, amount: body.amount });
      results.set(key, body.type === 'REQUEST_FREEZE' ? { status: 'ACCEPTED', kind: 'PERMANENT', freeze_id: freezes.at(-1)!.freeze_id }
        : { status: 'AVAILABLE', text: 'someone asked for my code', evidence_id: 'ST-1' });
      return { action_id: key, ready_at: new Date(Date.parse(START) + ((Date.now() - start) / (SECONDS_PER_MINUTE * 1000)) * 60_000).toISOString() };
    },
    readAction: async (_run: string, id: string) => ({ result: results.get(id) }),
    readFreeze: async (_run: string, id: string) => ({ ...freezes.find((freeze) => freeze.freeze_id === id)!, kind: 'PERMANENT', status: 'ACTIVE' }),
    reply: async () => {}, closeCase: async () => {},
  };
}

/** Judges like an AI that believes the victim, and says how it used each correction. */
const ai = { ask: async ({ task, input }: { task: string; input: { accountsToJudge: string[]; officerCorrections?: { id: string }[] } }) => {
  if (task === 'write closing') return { messageToCaller: 'done', reportToBank: 'done' };
  return {
    verdict: 'THEFT', reason: 'tricked', facts: ['F1'], unsureAbout: [],
    accounts: input.accountsToJudge.map((accountId) => ({ accountId, role: 'HOLDS_STOLEN_MONEY', confidence: 90, reason: 'r', facts: ['F1', 'F2'] })),
    ...(input.officerCorrections ? { usedAdvice: input.officerCorrections.map(({ id }) => ({ id, changedTheDecision: true, how: 'It pointed to the new payer' })) } : {}),
  };
} };

test('two victims of one account are linked, both freezes are placed, and an officer correction is used and shown', async () => {
  const db = await openDatabase(null);
  const events = new EventStore(db, 'http://city');
  const cases = new CaseStore(db);
  const corrections = new CorrectionStore(db);
  const run = await events.save({ run_id: 'R-1', n: 1, at: START, kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const city = smallCity();
  const rule = { basis: 'NB-M03', kind: 'PERMANENT', proof: ['TRACE'], policeReportAbove: null, approvalAbove: null, maxPerRequest: null, oneRequestPerAccount: false,
    lastsMinutes: null, confirmPoliceReportAbove: null, nightChannel: null, quotes: ['-'] };
  const card = { freezeRules: [rule], usualActivity: [], releaseConditions: [], releaseProof: [], releaseBasis: 'NB-M03', usualActivityBasis: null } as unknown as RuleCard;
  const tools = { cases, corrections, freezes: new FreezeStore(db), actions: new ActionRunner(db, city as never), city, ai, rules: { forBank: async () => card } } as unknown as Tools;

  const old = await cases.openCase(run.id, 'REPORT_THEFT', 'an older case', []);
  await corrections.adviceFor(old, { request: 'REPORT_THEFT', accountType: 'PERSONAL', dealtBefore: false, unusualMonth: true, moneyLeft: false });
  await corrections.add(old, { bank: 'NEON', writtenBy: 'Officer', was: 'NOT_THEFT', shouldBe: 'THEFT', why: 'A new payer and a busy month together mean fraud' });

  const context = { run, news: new Signal(), clock: new CityClock(START, '2027-01-02T00:00:00+06:00', SECONDS_PER_MINUTE) };
  const play = async (messageId: string, account: string, payment: string, n: number) => {
    const message = { run_id: 'R-1', n, at: START, kind: 'MESSAGE', id: messageId, bank: 'BCB', text: 'help', transfer_ref: payment, attachments: [], customer: { id: messageId, name: 'Test', accounts: [account] } } as never;
    await cases.addMessage(run.id, message);
    const caseId = await cases.openCase(run.id, 'REPORT_THEFT', 'theft', [payment]);
    const reading = { language: 'ENGLISH', request: 'REPORT_THEFT', reportedPayments: [payment], unsureAbout: [], fromFiles: [] } as never;
    await cases.saveReading(run.id, messageId, reading, caseId);
    await new TheftCase(await CaseWork.open(tools, context, caseId, message, reading)).run();
    return caseId;
  };
  const [first, second] = await Promise.all([play('M-1', 'BC-1', 'TX-1', 2), play('M-2', 'DW-2', 'TX-2', 3)]);

  const saved = await db.query('SELECT id, linked_cases, outcome FROM cases WHERE id = ANY($1) ORDER BY id', [[first, second]]);
  assert.deepEqual(saved.map((row) => [row.linked_cases, row.outcome]), [[[second], 'RECOVERED'], [[first], 'RECOVERED']]);
  assert.deepEqual(city.freezes.map((freeze) => freeze.amount).sort(), [4_000, 9_000]);
  const titles = (await db.query('SELECT title FROM steps WHERE run_id = $1', [run.id])).map((row) => row.title as string);
  assert.equal(titles.filter((title) => title === 'Used officer correction C1').length, 2, 'shown once in each case');
  assert.ok(titles.some((title) => title.startsWith('Linked with case')));
});

test('only an alike case gets a correction', () => {
  const base = { request: 'REPORT_THEFT' as const, accountType: 'BUSINESS', dealtBefore: true, unusualMonth: false, moneyLeft: false };
  assert.match(whyAlike(base, { ...base, accountType: 'AGENT' })!, /had dealt before in both/);
  assert.equal(whyAlike(base, { ...base, dealtBefore: false }), null);
  assert.equal(whyAlike(base, { ...base, accountType: 'AGENT', moneyLeft: true }), null);
  assert.equal(whyAlike(base, { ...base, request: 'RELEASE_FREEZE' }), null);
});

test('a case is closed before the run ends, even when the AI never answers again', async () => {
  const db = await openDatabase(null);
  const cases = new CaseStore(db);
  const run = await new EventStore(db, 'http://city').save({ run_id: 'R-2', n: 1, at: START, kind: 'BANK_JOINED', bank: 'NEON', token: 't' });
  const closedAt: number[] = [];
  const clock = new CityClock(START, '2027-01-01T23:25:00+06:00', SECONDS_PER_MINUTE);
  const city = { ...smallCity(), closeCase: async () => { closedAt.push(clock.minutesLeft()); } };
  let judged = 0;
  const silentAi = { ask: (question: Parameters<typeof ai.ask>[0]) => (question.task === 'judge theft' && ++judged > 1 ? new Promise(() => {}) : ai.ask(question)) };
  const rule = { basis: 'NB-M03', kind: 'PERMANENT', proof: ['TRACE'], policeReportAbove: null, approvalAbove: null, maxPerRequest: null, oneRequestPerAccount: false,
    lastsMinutes: null, confirmPoliceReportAbove: null, nightChannel: null, quotes: ['-'] };
  const card = { freezeRules: [rule], usualActivity: [], releaseConditions: [], releaseProof: [], releaseBasis: 'NB-M03', usualActivityBasis: null } as unknown as RuleCard;
  const tools = { cases, corrections: new CorrectionStore(db), freezes: new FreezeStore(db), actions: new ActionRunner(db, city as never), city, ai: silentAi, rules: { forBank: async () => card } } as unknown as Tools;
  const message = { run_id: 'R-2', n: 2, at: START, kind: 'MESSAGE', id: 'M-1', bank: 'BCB', text: 'help', transfer_ref: 'TX-1', attachments: [], customer: { id: 'C', name: 'Test', accounts: ['BC-1'] } } as never;
  await cases.addMessage(run.id, message);
  const caseId = await cases.openCase(run.id, 'REPORT_THEFT', 'theft', ['TX-1']);
  const reading = { language: 'ENGLISH', request: 'REPORT_THEFT', reportedPayments: ['TX-1'], unsureAbout: [], fromFiles: [] } as never;
  await cases.saveReading(run.id, 'M-1', reading, caseId);

  await new TheftCase(await CaseWork.open(tools, { run, news: new Signal(), clock }, caseId, message, reading)).run();

  assert.equal(judged, 2, 'the second question is the one without an answer');
  assert.equal(closedAt.length, 1, 'closed once');
  assert.ok(closedAt[0]! > 0, 'closed in time');
});
