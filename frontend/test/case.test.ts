import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CaseView, MapMove, MapStop, StepView } from '../../backend/src/portal/shapes.ts';
import { BOX, placeStops } from '../src/case/map-layout.ts';
import { caseAt, momentsOf } from '../src/case/replay.ts';
import { outcome, plain } from '../src/lib/words.ts';

const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 17, minute)).toISOString();
const stop = (key: string, id: string, role: MapStop['role'] = 'HOLDS_STOLEN_MONEY', frozen = 0): MapStop =>
  ({ key, id, role, frozen, bank: 'NEON', isOwn: true, confidence: 90, reason: null, facts: [], received: 0, stillThere: 0 });
const move = (from: string, to: string, minute: number, amount = 100): MapMove => ({ ref: `${from}${to}${minute}`, from, to, amount, at: at(minute) });
const step = (id: number, minute: number, title: string, result = ''): StepView =>
  ({ id, title, result, at: at(minute), messageId: 'M', actor: 'AI', reason: null, evidence: [], documents: [], failed: false });

test('accounts stand in columns by distance from the victim, and cash comes last', () => {
  const stops = [stop('v', 'BC-1', 'VICTIM'), stop('a', 'NB-1'), stop('b', 'NB-2'), stop('c', 'Cash', 'CASH')];
  const moves = [move('v', 'a', 1), move('a', 'c', 2), move('a', 'b', 3), move('b', 'c', 4)];
  const { placed } = placeStops(stops, moves, moves);
  const x = Object.fromEntries(placed.map((one) => [one.key, one.x]));
  assert.ok(x.v! < x.a! && x.a! < x.b! && x.b! < x.c!);
});

test('a loop of payments ends, and payments between the same accounts become one line', () => {
  const stops = [stop('v', 'BC-1', 'VICTIM'), stop('a', 'NB-1'), stop('b', 'NB-2')];
  const moves = [move('v', 'a', 1), move('v', 'a', 2), move('a', 'b', 3), move('b', 'a', 4)];
  const { placed, flows } = placeStops(stops, moves, moves);
  assert.equal(placed.length, 3);
  assert.deepEqual(flows.map((flow) => [flow.amount, flow.payments]), [[200, 2], [100, 1], [100, 1]]);
});

test('twelve accounts in one column do not overlap', () => {
  const stops = [stop('v', 'BC-1', 'VICTIM'), ...Array.from({ length: 12 }, (_, i) => stop(`a${i}`, `NB-${i}`))];
  const moves = Array.from({ length: 12 }, (_, i) => move('v', `a${i}`, i));
  const ys = placeStops(stops, moves, moves).placed.slice(1).map((one) => one.y);
  assert.ok(ys.every((y, i) => i === 0 || y - ys[i - 1]! > BOX.height));
});

test('a replay shows only what had happened by then', () => {
  const view = {
    moves: [move('v', 'a', 1)], stops: [stop('v', 'BC-1', 'VICTIM'), stop('a', 'NB-1', 'HOLDS_STOLEN_MONEY', 100)],
    steps: [step(1, 5, 'Decision: THEFT', 'NB-1: HOLDS_STOLEN_MONEY (90% sure)'), step(2, 9, 'Neon Bank froze the money', '100 Tk in NB-1, permanent')],
  } as unknown as CaseView;
  assert.deepEqual(momentsOf(view), [at(1), at(5), at(9)]);
  const account = (minute: number) => caseAt(view, at(minute)).stops[1]!;
  assert.deepEqual([account(1).role, account(1).frozen], ['NOT_JUDGED', 0]);
  assert.deepEqual([account(5).role, account(5).frozen], ['HOLDS_STOLEN_MONEY', 0]);
  assert.equal(account(9).frozen, 100);
});

test('codes become words, and ids stay as they are', () => {
  assert.equal(plain('NB-44: HOLDS_STOLEN_MONEY (90% sure)'), 'NB-44: holds stolen money (90% sure)');
  assert.equal(plain('Decision: THEFT'), 'Decision: theft');
  assert.equal(plain('Rule NB-M03 and TX-12'), 'Rule NB-M03 and TX-12');
});

test('an open case is "in progress" only while its run is alive', () => {
  assert.equal(outcome(null, false).word, 'In progress');
  assert.equal(outcome(null, true).word, 'Not finished');
});
