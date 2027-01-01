import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiUnavailableError } from '../src/ai/ai-client.ts';
import { readPoliceReport } from '../src/cases/police-report.ts';
import { CityClock } from '../src/runs/city-clock.ts';
import { Signal } from '../src/runs/signal.ts';

const START = '2027-01-01T23:00:00+06:00';
const REPORT = { isPoliceReport: true, transactionIds: ['TX-1'], amounts: [9_000], summary: 's' };

function play(failures: number, minutes: number, error: Error = new AiUnavailableError('No AI model answered')) {
  let asked = 0;
  const steps: string[] = [];
  const work = {
    context: { run: { cityRunId: 'R-1' }, clock: new CityClock(START, new Date(Date.parse(START) + minutes * 60_000).toISOString(), 0.01), news: new Signal() },
    tools: { city: { readFile: async () => Buffer.from('pdf') }, ai: { ask: async () => { if (++asked <= failures) throw error; return REPORT; } } },
    message: { id: 'M-1' }, runId: 1, step: async ({ title }: { title: string }) => { steps.push(title); },
  };
  return { result: readPoliceReport(work as never, { id: 'F-1', name: 'gd.pdf', url: '' }), steps, asked: () => asked };
}

test('an overloaded AI is asked again until the police report is read', async () => {
  const { result, steps, asked } = play(3, 60);
  assert.deepEqual(await result, REPORT);
  assert.equal(asked(), 4);
  assert.deepEqual(steps, ['Could not read the police report yet'], 'the trouble is recorded once');
});

test('reading a police report stops near the end of the run, and other errors are not repeated', async () => {
  await assert.rejects(play(10_000, 10).result, AiUnavailableError);
  const broken = play(1, 60, new Error('file not found'));
  await assert.rejects(broken.result, /file not found/);
  assert.equal(broken.asked(), 1);
});
