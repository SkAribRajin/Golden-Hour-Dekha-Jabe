import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numbersIn, problemsForCustomer } from '../src/cases/closing.ts';
import { whyReportDoesNotMatch } from '../src/cases/police-report.ts';
import type { Transfer } from '../src/city/records.ts';
import { withNightHours, type FreezeRule, type Proof } from '../src/documents/rule-cards.ts';
import { planFreeze } from '../src/freezing/plan-freeze.ts';

const rule = (changes: Partial<FreezeRule>): FreezeRule => ({
  basis: 'DOC', kind: 'PERMANENT', proof: ['TRACE'], policeReportAbove: null, approvalAbove: null, maxPerRequest: null,
  oneRequestPerAccount: false, lastsMinutes: null, confirmPoliceReportAbove: null, nightChannel: null, quotes: ['-'], ...changes,
});
const proof = (...items: Proof[]) => new Set<Proof>(['TRACE', 'ACCOUNT_CHECK', ...items]);
const permanent = rule({ basis: 'P', policeReportAbove: 25_000 });
const temporary = rule({ basis: 'T', kind: 'TEMPORARY', proof: ['TRACE', 'CALLER_STATEMENT'], lastsMinutes: 30 });

test('a permanent freeze is chosen when its proof is there, otherwise a temporary one', () => {
  assert.equal(planFreeze([temporary, permanent], 25_000, proof(), '22:00').rule.basis, 'P');
  const waiting = planFreeze([temporary, permanent], 50_000, proof(), '22:00');
  assert.deepEqual([waiting.rule.basis, waiting.missing], ['T', ['CALLER_STATEMENT']]);
  assert.equal(planFreeze([temporary, permanent], 50_000, proof('CALLER_STATEMENT', 'POLICE_REPORT'), '22:00').rule.basis, 'P');
});

test('a request limit splits the amount, and a large amount needs approval', () => {
  assert.equal(planFreeze([rule({ maxPerRequest: 50_000 })], 80_000, proof(), '22:00').amount, 50_000);
  assert.equal(planFreeze([rule({ approvalAbove: 100_000 })], 100_000, proof(), '22:00').needsApproval, false);
  assert.equal(planFreeze([rule({ approvalAbove: 100_000 })], 100_001, proof(), '22:00').needsApproval, true);
});

test('the night desk is used only during its hours, also after midnight', () => {
  const night = [rule({ nightChannel: { from: '23:30', to: '06:00' } })];
  const channels = ['23:29', '23:30', '02:00', '06:00'].map((time) => planFreeze(night, 1, proof(), time).channel);
  assert.deepEqual(channels, [undefined, 'NIGHT', 'NIGHT', undefined]);
  assert.equal(withNightHours(rule({ nightChannel: { from: '11:30', to: '06:00' } })).nightChannel!.from, '23:30');
});

test('a police report must match the amount and the transaction in the records', () => {
  const payment = { ref: 'TX-1', amount: 50_000 } as Transfer;
  const report = { isPoliceReport: true, transactionIds: ['TX-1'], amounts: [50_000], summary: '' };
  assert.equal(whyReportDoesNotMatch(report, [payment]), null);
  assert.match(whyReportDoesNotMatch({ ...report, amounts: [80_000] }, [payment])!, /80000/);
  assert.match(whyReportDoesNotMatch({ ...report, transactionIds: ['TX-9'] }, [payment])!, /TX-9/);
  assert.match(whyReportDoesNotMatch({ ...report, isPoliceReport: false }, [payment])!, /not a police report/);
});

test('a message to a customer can not invent amounts, name other accounts or leak details', () => {
  assert.deepEqual([...numbersIn('১,৩০,০০০ টাকা, TX-5175341, NB-1864, BC-M04, 2027-01-01 23:30')], [130_000]);
  const mine = { mayShareDetails: true, ownAccounts: ['NB-1'] };
  assert.deepEqual(problemsForCustomer('20,000 Tk from NB-1 is frozen', mine, new Set([20_000])), []);
  assert.deepEqual(problemsForCustomer('আপনার ২০,০০০ টাকা ফ্রিজ। ভালো থাকবেন।', mine, new Set([20_000])), []);
  assert.equal(problemsForCustomer('Apnar 20,000 Taka recover kora hoyeche', { ...mine, outcome: 'RECOVERED' }, new Set([20_000])).length, 1, 'a freeze is not a refund');
  assert.equal(problemsForCustomer('offer ti shotي', mine, new Set()).length, 1);
  assert.equal(problemsForCustomer('bank er sathe যোগাযোগ korun', mine, new Set(), 'BANGLISH').length, 1);
  assert.equal(problemsForCustomer('30,000 Tk went to BC-9', mine, new Set([20_000])).length, 2);
  assert.equal(problemsForCustomer('20000 Tk', { ...mine, mayShareDetails: false }, new Set([20_000])).length, 1);
});
