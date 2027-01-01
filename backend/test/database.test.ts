import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect } from '../src/store/database.ts';

const failing = (code: string, times: number) => {
  let tries = 0;
  return { tries: () => tries, connect: async () => {
    if (++tries <= times) throw Object.assign(new Error(code), { code });
    return 'connected';
  } };
};

test('a short network drop is only a short wait, and other errors are not hidden', async () => {
  const drop = failing('ENOTFOUND', 2);
  assert.equal(await connect(drop), 'connected');
  assert.equal(drop.tries(), 3);

  const wrongPassword = failing('28P01', 1);
  await assert.rejects(connect(wrongPassword), /28P01/);
  assert.equal(wrongPassword.tries(), 1);

  await assert.rejects(connect(failing('ENOTFOUND', 1_000), 400), /ENOTFOUND/, 'gives up in the end');
});
