import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findDoubts } from '../src/investigation/doubts.ts';

test('the officer sees what we could not know, even when the AI does not mention it', () => {
  const holder = (accountId: string, bank: string, view: string) => ({ accountId, record: { account: { bank, view } } }) as never;
  const judged = (accountId: string, confidence: number) => ({ accountId, role: 'HOLDS_STOLEN_MONEY' as const, confidence, reason: '', facts: [] });

  assert.deepEqual(findDoubts({ unsureAbout: [], accounts: [judged('NB-1', 85)] }, [holder('NB-1', 'NEON', 'FULL')], 'a caller asked for my code'), []);

  const doubts = findDoubts({ unsureAbout: ['The note'], accounts: [judged('SK-1', 75)] }, [holder('SK-1', 'SKY', 'LIMITED')], null);
  assert.equal(doubts.length, 4);
  assert.equal(doubts[0], 'The note');
  assert.match(doubts[1]!, /did not say/);
  assert.match(doubts[2]!, /Skyline Bank shares only basic facts/);
  assert.match(doubts[3]!, /75% sure/);
});
