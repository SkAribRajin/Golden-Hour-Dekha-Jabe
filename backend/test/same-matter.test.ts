import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSameMatter } from '../src/cases/same-matter.ts';

test('a relative who names the victim and the same amount joins the earlier case, even if the AI misses it', () => {
  const earlier = [{ caseId: 7, victim: { id: 'C-1', name: 'Salma Akter' }, stolen: 50_000 }];
  const find = (text: string, change: object = {}, writer = 'C-2', reports = earlier) =>
    findSameMatter({ text, customer: { id: writer, name: 'Rafi', accounts: [] } } as never, { request: 'REPORT_THEFT', reportedPayments: [], claimedAmount: 50_000, ...change } as never, reports);

  assert.equal(find('Amar ammu SALMA  akter, 50000 taka churi hoise'), 7);
  assert.equal(find('Amar 50000 taka churi hoise'), null, 'names nobody');
  assert.equal(find('Salma Akteruzzaman er 50000 taka'), null, 'another name');
  assert.equal(find('Salma Akter er taka', { claimedAmount: 9_000 }), null, 'another amount');
  assert.equal(find('Salma Akter er taka', { claimedAmount: null }), null, 'no amount');
  assert.equal(find('Ami Salma Akter', {}, 'C-1'), null, 'the victim may report a second theft');
  assert.equal(find('Salma Akter er taka', { request: 'ACCOUNT_DETAILS' }), null);
  assert.equal(find('Salma Akter er taka', {}, 'C-2', [...earlier, { ...earlier[0]!, caseId: 8 }]), null, 'two cases fit');
});
