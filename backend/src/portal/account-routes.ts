import '@fastify/cookie';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BANK_NAMES, type BankId } from '../banks.ts';
import type { AccountStore } from './account-store.ts';
import { SESSION_COOKIE } from './guard.ts';

const bank = z.enum(Object.keys(BANK_NAMES) as [BankId, ...BankId[]]);
const signUpSchema = z.object({
  name: z.string().trim().min(2, 'Write your name').max(80),
  email: z.email('Write a full email address').max(200),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
  bank,
});
const signInSchema = z.object({ email: z.string().max(200), password: z.string().max(200) });
const COOKIE_SECONDS = 12 * 3600;
/** Judges and our team may share one address, so this is generous. */
const LIMIT = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

/** Sign up, sign in and sign out. Open to everyone. */
export function accountRoutes(accounts: AccountStore, secureCookies: boolean) {
  return async (api: FastifyInstance): Promise<void> => {
    api.get('/me', async (request) => ({ person: request.person }));

    api.post('/sign-up', LIMIT, async (request, reply) => {
      const form = signUpSchema.safeParse(request.body);
      if (!form.success) return reply.code(400).send({ error: 'INVALID', message: form.error.issues[0]!.message });
      const { name, email, password } = form.data;
      const isNew = await accounts.signUp(name, email, password, form.data.bank);
      if (!isNew) return reply.code(409).send({ error: 'EMAIL_USED', message: 'This email already has an account. Sign in instead.' });
      return { ok: true };
    });

    api.post('/sign-in', LIMIT, async (request, reply) => {
      const form = signInSchema.safeParse(request.body);
      const token = form.success ? await accounts.signIn(form.data.email, form.data.password) : null;
      if (!token) return reply.code(401).send({ error: 'WRONG_LOGIN', message: 'The email or the password is wrong.' });
      reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: COOKIE_SECONDS });
      return { person: await accounts.personOf(token) };
    });

    api.post('/sign-out', async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE];
      if (token) await accounts.signOut(token);
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return { ok: true };
    });
  };
}
