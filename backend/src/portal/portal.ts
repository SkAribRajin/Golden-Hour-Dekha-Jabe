import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BANK_NAMES, type BankId } from '../banks.ts';
import type { CorrectionStore } from '../store/correction-store.ts';
import type { Database } from '../store/database.ts';
import { accountRoutes } from './account-routes.ts';
import { AccountStore } from './account-store.ts';
import { AdminService } from './admin-service.ts';
import { CaseRecords } from './case-records.ts';
import { CaseService } from './case-service.ts';
import { findPerson, fromOurSite, only } from './guard.ts';
import { LibraryService } from './library-service.ts';
import type { RulebookEntry } from './shapes.ts';
import type { Viewer } from './visibility.ts';

const runFilter = z.object({ run: z.coerce.number().int().positive().optional() });
const activityFilter = runFilter.extend({ bank: z.string().optional(), actor: z.enum(['AI', 'CODE', 'CITY']).optional(), failed: z.literal('1').optional() });
const idParam = z.object({ id: z.coerce.number().int().positive() });
const docParam = z.object({ docId: z.string().max(40) });
const bankParam = z.object({ bank: z.enum(Object.keys(BANK_NAMES) as [BankId, ...BankId[]]) });
const noticeBody = z.object({ text: z.string().trim().min(3, 'Write the notice first').max(500, 'Use at most 500 characters') });
const officerBody = z.object({ status: z.enum(['ACTIVE', 'REJECTED']) });
const correctionBody = z.object({
  shouldBe: z.enum(['THEFT', 'NOT_THEFT', 'RELEASE', 'KEEP']), why: z.string().trim().min(10, 'Say why in at least 10 characters').max(400, 'Use at most 400 characters'),
});
const accessBody = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) });

/** The rules a bank has now, without the changes that belong to one run. */
export type RulesOf = (bank: string) => Promise<NonNullable<RulebookEntry['card']>>;

/** Everything under /api: sign-in for all, one group for the admin and one for bank officers. */
export function portal(db: Database, accounts: AccountStore, corrections: CorrectionStore, secureCookies: boolean, rulesOf: RulesOf) {
  const cases = new CaseService(new CaseRecords(db), corrections);
  const library = new LibraryService(db);
  const admin = new AdminService(db, cases, accounts);

  return async (api: FastifyInstance): Promise<void> => {
    await api.register(cookie);
    await api.register(rateLimit, { global: false });
    api.decorateRequest('person', null);
    api.addHook('onRequest', fromOurSite);
    api.addHook('onRequest', findPerson(accounts));
    api.addHook('onSend', async (_request, reply) => { reply.header('cache-control', 'no-store'); });
    api.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'NOT_FOUND' }));
    api.setErrorHandler((error, _request, reply) => {
      if (error instanceof z.ZodError) return reply.code(400).send({ error: 'INVALID', message: error.issues[0]?.message });
      const status = (error as { statusCode?: number }).statusCode ?? 500;
      if (status >= 500) console.error('Portal request failed:', (error as Error).message);
      return reply.code(status).send({ error: status === 429 ? 'TOO_MANY_TRIES' : 'FAILED', message: status === 429 ? 'Too many tries. Wait a minute.' : undefined });
    });

    await api.register(accountRoutes(accounts, secureCookies));
    await api.register(async (group) => adminRoutes(group), { prefix: '/admin' });
    await api.register(async (group) => bankRoutes(group), { prefix: '/bank' });
  };

  function adminRoutes(group: FastifyInstance): void {
    group.addHook('onRequest', only('ADMIN'));
    shared(group, () => ({ bank: null }));
    group.get('/overview', (request) => admin.overview(runFilter.parse(request.query).run));
    group.get('/banks', () => admin.banks());
    group.get('/log', () => accounts.recentLog());
    group.get('/rules', (): Promise<RulebookEntry[]> => Promise.all(Object.keys(BANK_NAMES).map(async (bank) => ({ bank, card: await rulesOf(bank).catch(() => null) }))));
    group.get('/failures', (request) => admin.failures(runFilter.parse(request.query).run));
    group.get('/costs', (request) => admin.costs(runFilter.parse(request.query).run));
    group.get('/activity', (request) => {
      const { run, bank, actor, failed } = activityFilter.parse(request.query);
      return admin.activity({ runId: run, bank, actor, failedOnly: failed === '1' });
    });
    group.post('/officers/:id', async (request, reply) =>
      done(reply, await accounts.decideOfficer(idParam.parse(request.params).id, officerBody.parse(request.body).status, request.person!.email)));
    group.post('/banks/:bank', async (request, reply) =>
      done(reply, await accounts.setBankAccess(bankParam.parse(request.params).bank, accessBody.parse(request.body).status, request.person!.email)));
  }

  function bankRoutes(group: FastifyInstance): void {
    group.addHook('onRequest', only('OFFICER'));
    const bankOf = (request: FastifyRequest) => request.person!.bank;
    shared(group, (request) => ({ bank: bankOf(request) }));
    group.post('/cases/:id/corrections', async (request, reply) => {
      const { shouldBe, why } = correctionBody.parse(request.body);
      return done(reply, await cases.correct(request.person!, idParam.parse(request.params).id, shouldBe, why));
    });
    group.post('/corrections/:id/remove', async (request, reply) => done(reply, await corrections.remove(idParam.parse(request.params).id, bankOf(request))));
    group.get('/notices', (request) => library.notices(bankOf(request)));
    group.post('/notices', async (request) => {
      await library.addNotice(bankOf(request), noticeBody.parse(request.body).text, request.person!.name);
      return { ok: true };
    });
    group.put('/notices/:id', async (request, reply) =>
      done(reply, await library.replaceNotice(bankOf(request), idParam.parse(request.params).id, noticeBody.parse(request.body).text, request.person!.name)));
    group.post('/notices/:id/remove', async (request, reply) => done(reply, await library.removeNotice(bankOf(request), idParam.parse(request.params).id)));
  }

  /** The same pages for both. What they contain depends on the viewer. */
  function shared(group: FastifyInstance, viewerOf: (request: FastifyRequest) => Viewer): void {
    group.get('/runs', () => cases.runs());
    group.get('/cases', (request) => cases.list(viewerOf(request), runFilter.parse(request.query).run));
    group.get('/cases/:id', async (request, reply) => (await cases.open(viewerOf(request), idParam.parse(request.params).id)) ?? missing(reply));
    group.get('/freezes', (request) => cases.freezes(viewerOf(request), runFilter.parse(request.query).run));
    group.get('/questions', (request) => library.questions(viewerOf(request), runFilter.parse(request.query).run));
    group.get('/documents', (request) => library.documents(viewerOf(request).bank));
    group.get('/documents/:docId', async (request, reply) =>
      (await library.documentText(viewerOf(request).bank, docParam.parse(request.params).docId)) ?? missing(reply));
  }
}

function missing(reply: FastifyReply): FastifyReply {
  return reply.code(404).send({ error: 'NOT_FOUND' });
}

function done(reply: FastifyReply, worked: boolean): FastifyReply | { ok: true } {
  return worked ? { ok: true } : missing(reply);
}
