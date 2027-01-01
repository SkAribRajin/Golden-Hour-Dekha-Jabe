import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slidesOf } from '../src/pages/admin/rulebook-slides.ts';

const rule = { kind: 'PERMANENT' as const, basis: 'NB-M03', proof: ['TRACE'], quotes: ['Every freeze needs a trace.', 'Above 25,000 Tk, add a police report.'], policeReportAbove: null,
  approvalAbove: null, maxPerRequest: null, oneRequestPerAccount: false, lastsMinutes: null, confirmPoliceReportAbove: null, nightChannel: null };
const release = { releaseProof: ['TRACE'], releaseConditions: [], releaseBasis: 'NB-M03' };

test('a bank gets slides only for the rules it has, with its own amounts and words', () => {
  assert.deepEqual(slidesOf({ freezeRules: [rule], ...release }).map((slide) => slide.scene.name), ['proof', 'release']);
  const police = slidesOf({ freezeRules: [{ ...rule, policeReportAbove: 25_000 }], ...release })[1]!;
  assert.match(police.rule, /25,000 Tk/);
  assert.equal(police.quote, 'Above 25,000 Tk, add a police report.');
  assert.doesNotMatch(police.weDo, /temporary/, 'this bank has no temporary freeze');
});
