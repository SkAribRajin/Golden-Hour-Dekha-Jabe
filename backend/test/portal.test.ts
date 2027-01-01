import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { AccountStore } from '../src/portal/account-store.ts';
import { findAttention, type AttentionInput } from '../src/portal/attention.ts';
import { portal } from '../src/portal/portal.ts';
import type { CaseView, CostView } from '../src/portal/shapes.ts';
import { CaseStore } from '../src/store/case-store.ts';
import { CorrectionStore } from '../src/store/correction-store.ts';
import { openDatabase } from '../src/store/database.ts';
import { EventStore } from '../src/store/event-store.ts';
import { FreezeStore } from '../src/store/freeze-store.ts';

const AT = '2027-01-01T23:00:00+06:00';
const PASSWORD = 'a long password';
const TOKEN = 'bank-token-secret';

/** One theft: a BCB customer loses 50,000 Tk, and it goes on to NEON (30,000, frozen) and DOEL (20,000). OHB and SKY are not involved. */
async function setUp() {
  const db = await openDatabase(null);
  const accounts = new AccountStore(db);
  await accounts.saveAdmin('admin@city.test', PASSWORD);
  const server = Fastify();
  const routes: { method: string; url: string }[] = [];
  server.addHook('onRoute', ({ method, url }) => void routes.push(...[method].flat().filter((m) => m !== 'HEAD').map((m) => ({ method: m, url }))));
  await server.register(portal(db, accounts, new CorrectionStore(db), false, async (bank) => {
    if (bank === 'SKY') throw new Error('not read yet');
    return { freezeRules: [], releaseProof: [], releaseConditions: [], releaseBasis: `${bank}-1` };
  }), { prefix: '/api' });

  const run = await new EventStore(db, 'http://city').save({ run_id: 'R-1', n: 1, at: AT, kind: 'BANK_JOINED', bank: 'BCB', token: TOKEN });
  const store = new CaseStore(db);
  await store.addMessage(run.id, { run_id: 'R-1', n: 2, at: AT, kind: 'MESSAGE', id: 'M-1', bank: 'BCB', text: 'secret words, call 01712345678', transfer_ref: 'TX-1',
    attachments: [], customer: { id: 'C-1', name: 'Karima Sultana', accounts: ['BC-1111'] } } as never);
  const caseId = await store.openCase(run.id, 'REPORT_THEFT', 'Karima Sultana: lost money', ['TX-1']);
  await store.saveReading(run.id, 'M-1', { request: 'REPORT_THEFT' } as never, caseId);
  const move = (ref: string, from: string, to: string, amount: number) => ({ ref, from, to, at: AT, amount });
  const holder = (id: string, bank: string, received: number, stillThere: number) =>
    ({ accountId: id, record: { account: { bank, type: 'PERSONAL' } }, received, stillThere, arrivals: [], departures: [] });
  await store.saveInvestigation(caseId, {
    movements: [move('TX-1', 'BC-1111', 'BC-2222', 50_000), move('TX-2', 'BC-2222', 'NB-3333', 30_000), move('TX-3', 'BC-2222', 'DW-4444', 20_000)],
    holders: [holder('BC-2222', 'BCB', 50_000, 0), holder('NB-3333', 'NEON', 30_000, 30_000), holder('DW-4444', 'DOEL', 20_000, 20_000)], cashedOut: 0,
  } as never, [{ id: 'F1', about: 'NB-3333', text: 'NEON private fact' }, { id: 'F2', about: 'DW-4444', text: 'DOEL private fact' }]);
  const judged = (accountId: string) => ({ accountId, role: 'HOLDS_STOLEN_MONEY' as const, confidence: 90, reason: `private reason of ${accountId}`, facts: [] });
  await store.saveJudgement(caseId, { verdict: 'THEFT', reason: 'Karima was tricked, and NB-3333 has the money', facts: ['F1'], unsureAbout: [], heardCustomer: true,
    accounts: ['BC-2222', 'NB-3333', 'DW-4444'].map(judged) });
  await new FreezeStore(db).save(run.id, caseId, { freezeId: 'FZ-1', accountId: 'NB-3333', bank: 'NEON', amount: 30_000, kind: 'PERMANENT', status: 'ACTIVE', basis: 'NB-M03', trace: [], expiresAt: null });
  await store.addStep(run.id, 'M-1', { actor: 'AI', title: 'Read the message', result: 'Karima Sultana wrote secret words', cityTime: AT });
  await store.addStep(run.id, 'M-1', { actor: 'AI', title: 'Decision: THEFT', result: 'NB-3333: HOLDS_STOLEN_MONEY', evidence: ['F1 NB-3333: NEON private fact', 'F2 DW-4444: DOEL private fact', 'TX-1'], cityTime: AT });
  await store.addStep(run.id, 'M-1', { actor: 'CITY', title: 'A bank failed', result: 'x', failed: true });
  const cost = (message: string | null, runId: number | null, usd: number) => db.query(
    `INSERT INTO ai_calls (run_id, message_id, task, model, key_number, input_tokens, output_tokens, cost_usd, ms, answer) VALUES ($1, $2, 't', 'm', 1, 1, 1, $3, 1, 'raw ai answer')`, [runId, message, usd]);
  await cost('M-1', run.id, 0.5); await cost('M-9', run.id, 0.25); await cost(null, null, 0.125);

  const call = async (method: string, url: string, cookie = '', body?: object, origin = 'http://localhost:9000') => {
    const answer = await server.inject({ method: method as 'GET', url, headers: { cookie, origin, host: 'localhost:9000', 'content-type': 'application/json' }, payload: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    return { status: answer.statusCode, text: answer.body, json: () => answer.json(), cookie: String(answer.headers['set-cookie'] ?? '').split(';')[0]! };
  };
  const signIn = async (email: string) => (await call('POST', '/api/sign-in', '', { email, password: PASSWORD })).cookie;
  const admin = await signIn('admin@city.test');
  const officer = async (bank: string, approve = true) => {
    const email = `${bank.toLowerCase()}@city.test`;
    await call('POST', '/api/sign-up', '', { name: `Officer ${bank}`, email, password: PASSWORD, bank });
    const id = (await accounts.officers()).find((other) => other.email === email)!.id;
    if (approve) await call('POST', `/api/admin/officers/${id}`, admin, { status: 'ACTIVE' });
    return signIn(email);
  };
  return { db, store, call, admin, officer, caseId, routes };
}

test('a bank sees only its own side of a shared case, and an uninvolved bank finds nothing', async () => {
  const { call, officer, caseId, admin } = await setUp();
  const mine: Record<string, string[]> = {
    BCB: ['BC-1111', 'BC-2222', 'Karima', 'secret words'], NEON: ['NB-3333', 'NEON private fact'], DOEL: ['DW-4444', 'DOEL private fact'],
  };
  for (const bank of Object.keys(mine)) {
    const cookie = await officer(bank);
    const page = (await call('GET', `/api/bank/cases/${caseId}`, cookie)).text + (await call('GET', '/api/bank/cases', cookie)).text + (await call('GET', '/api/bank/freezes', cookie)).text;
    for (const [owner, secrets] of Object.entries(mine)) {
      for (const secret of secrets) assert.equal(page.includes(secret), owner === bank, `${bank} and "${secret}"`);
    }
  }
  for (const bank of ['OHB', 'SKY']) {
    const cookie = await officer(bank);
    assert.equal((await call('GET', `/api/bank/cases/${caseId}`, cookie)).status, 404);
    assert.deepEqual((await call('GET', '/api/bank/cases', cookie)).json(), []);
  }
  const everything = (await call('GET', `/api/admin/cases/${caseId}`, admin)).json() as CaseView;
  assert.deepEqual(everything.money, { stolen: 50_000, frozen: 30_000, cash: 0, open: 20_000 });
});

test('every data route refuses the signed-out, the waiting, the suspended and the wrong role', async () => {
  const { call, officer, admin, routes } = await setUp();
  const data = routes.filter(({ url }) => /^\/api\/(admin|bank)\//.test(url)).map(({ method, url }) => ({ method, url: url.replace(':id', '1').replace(':bank', 'NEON') }));
  assert.ok(data.length > 15, 'the list of routes was found');
  const waiting = await officer('DOEL', false);
  const neon = await officer('NEON');
  assert.equal((await call('GET', '/api/bank/cases', neon)).status, 200);
  for (const { method, url } of data) {
    assert.equal((await call(method, url)).status, 401, `${method} ${url} signed out`);
    assert.equal((await call(method, url, waiting)).status, 403, `${method} ${url} waiting`);
    assert.equal((await call(method, url, url.startsWith('/api/admin') ? neon : admin)).status, 403, `${method} ${url} wrong role`);
  }
  await call('POST', '/api/admin/banks/NEON', admin, { status: 'SUSPENDED' });
  for (const { method, url } of data) assert.equal((await call(method, url, neon)).status, 403, `${method} ${url} suspended while signed in`);
  await call('POST', '/api/admin/banks/NEON', admin, { status: 'ACTIVE' });
  assert.equal((await call('GET', '/api/bank/cases', neon)).status, 200, 'restored at once');
});

test('no answer to anyone holds a token, a phone number, a password hash or a raw AI answer', async () => {
  const { db, call, officer, admin, routes, caseId } = await setUp();
  const bcb = await officer('BCB');
  const hashes = (await db.query('SELECT password_hash FROM officers')).map((row) => row.password_hash as string);
  for (const { url } of routes.filter((route) => route.method === 'GET' && !route.url.includes(':docId'))) {
    const cookie = url.startsWith('/api/admin') ? admin : bcb;
    const { text, status } = await call('GET', url.replace(':id', String(caseId)), cookie);
    assert.equal(status, 200, url);
    for (const secret of [TOKEN, '01712345678', 'raw ai answer', ...hashes]) assert.ok(!text.includes(secret), `${url} holds ${secret}`);
  }
});

test('notices reach the AI at once, and one bank can not touch another bank\'s', async () => {
  const { store, call, officer } = await setUp();
  const [bcb, neon] = [await officer('BCB'), await officer('NEON')];
  const texts = async () => (await store.noticesOf('BCB')).map((notice) => notice.text);
  await call('POST', '/api/bank/notices', bcb, { text: 'Open until 5' });
  assert.deepEqual(await texts(), ['Open until 5']);
  const { id } = (await call('GET', '/api/bank/notices', bcb)).json()[0];
  assert.equal((await call('PUT', `/api/bank/notices/${id}`, neon, { text: 'hacked' })).status, 404);
  assert.equal((await call('POST', `/api/bank/notices/${id}/remove`, neon)).status, 404);
  await call('PUT', `/api/bank/notices/${id}`, bcb, { text: 'Open until 6' });
  assert.deepEqual(await texts(), ['Open until 6']);
  await call('POST', `/api/bank/notices/${id + 1}/remove`, bcb);
  assert.deepEqual(await texts(), []);
  assert.equal((await call('GET', '/api/bank/notices', bcb)).json().length, 2, 'the history stays');
});

test('an involved officer can correct a decision, without leaking names, and others can not', async () => {
  const { call, officer, caseId } = await setUp();
  const [bcb, sky] = [await officer('BCB'), await officer('SKY')];
  const send = (cookie: string, shouldBe: string) => call('POST', `/api/bank/cases/${caseId}/corrections`, cookie, { shouldBe, why: 'Karima Sultana paid NB-3333 for a phone she bought' });
  assert.equal((await send(sky, 'NOT_THEFT')).status, 404);
  assert.equal((await send(bcb, 'THEFT')).status, 404, 'the system already said so');
  assert.equal((await send(bcb, 'RELEASE')).status, 404, 'not a decision of a theft case');
  assert.equal((await send(bcb, 'NOT_THEFT')).status, 200);
  const page = (await call('GET', `/api/bank/cases/${caseId}`, await officer('NEON'))).json() as CaseView;
  assert.equal(page.corrections[0]!.writtenBy, null);
  assert.ok(!/Karima|Sultana|NB-3333/.test(page.corrections[0]!.why), page.corrections[0]!.why);
});

test('the costs add up to the total', async () => {
  const { call, admin } = await setUp();
  const costs = (await call('GET', '/api/admin/costs', admin)).json() as CostView;
  assert.equal(costs.total, 0.875);
  assert.equal(costs.cases.reduce((total, item) => total + item.cost, 0) + costs.withoutCase + costs.preparation, costs.total);
});

test('a wrong password and an unknown email look the same, and other websites can not send changes', async () => {
  const { call } = await setUp();
  const wrong = await call('POST', '/api/sign-in', '', { email: 'admin@city.test', password: 'wrong password' });
  const unknown = await call('POST', '/api/sign-in', '', { email: 'nobody@city.test', password: 'wrong password' });
  assert.equal(wrong.status, 401);
  assert.deepEqual([wrong.status, wrong.text], [unknown.status, unknown.text]);
  assert.equal((await call('POST', '/api/sign-in', '', { email: 'admin@city.test', password: PASSWORD }, 'https://evil.test')).status, 403);
  assert.equal((await call('GET', '/api/nothing-here')).status, 404);
});

test('attention: each reason starts exactly at its limit', () => {
  const now = new Date(AT);
  const base: AttentionInput = { isOpen: true, cityNow: now, freezes: [], exposed: [], verdict: 'THEFT', unsureAccounts: [], unsure: [], hasFailedMessage: false };
  const temporary = (minutes: number) => [{ account: 'NB-1', amount: 5, kind: 'TEMPORARY', status: 'ACTIVE', expiresAt: new Date(now.getTime() + minutes * 60_000).toISOString() }];
  const kinds = (changes: Partial<AttentionInput>) => findAttention({ ...base, ...changes }).map((item) => item.kind);
  assert.deepEqual(kinds({}), []);
  assert.deepEqual(kinds({ freezes: temporary(10) }), ['URGENT']);
  assert.deepEqual(kinds({ freezes: temporary(10.1) }), []);
  assert.deepEqual(kinds({ freezes: temporary(5), isOpen: false }), [], 'a closed case is not urgent');
  assert.deepEqual(kinds({ exposed: [{ account: 'NB-1', amount: 1 }] }), ['URGENT']);
  assert.deepEqual(kinds({ verdict: 'UNSURE' }), ['UNSURE']);
  assert.deepEqual(kinds({ unsure: ['who owns it'], hasFailedMessage: true }), ['NEEDS_PERSON', 'UNSURE']);
});

test('the rulebook shows every bank, also when one bank has not been read yet', async () => {
  const { call, admin } = await setUp();
  const rules = (await call('GET', '/api/admin/rules', admin)).json() as { bank: string; card: { releaseBasis: string } | null }[];
  assert.deepEqual(rules.map(({ bank, card }) => [bank, card?.releaseBasis]), [['BCB', 'BCB-1'], ['DOEL', 'DOEL-1'], ['NEON', 'NEON-1'], ['OHB', 'OHB-1'], ['SKY', undefined]]);
});
