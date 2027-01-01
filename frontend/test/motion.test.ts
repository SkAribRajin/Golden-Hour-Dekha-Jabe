import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromOldPlace, toMs } from '../src/lib/motion.ts';

test('a duration is read in ms and in s, and a missing one means no motion', () => {
  assert.deepEqual(['220ms', '.22s', ' 0ms', '0s', ''].map(toMs), [220, 220, 0, 0, 0]);
});

test('the marker starts where the last tab was', () => {
  const old = { left: 10, top: 0, width: 50, height: 40 };
  assert.equal(fromOldPlace(old, { left: 110, top: 0, width: 100, height: 40 }), 'translate(-100px, 0px) scale(0.5, 1)');
});
