import '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AccountStore } from './account-store.ts';
import type { Person } from './shapes.ts';

export const SESSION_COOKIE = 'golden_hour_session';

declare module 'fastify' {
  interface FastifyRequest { person: Person | null }
}

/** Who may use a group of routes. Each group is registered with exactly one of these, so a new route can't be left open. */
export type Audience = 'ADMIN' | 'OFFICER';

/** Runs before every portal request. Reads the person from the database each time. */
export function findPerson(accounts: AccountStore) {
  return async (request: FastifyRequest): Promise<void> => {
    const token = request.cookies[SESSION_COOKIE];
    request.person = token ? await accounts.personOf(token) : null;
  };
}

export function only(audience: Audience) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    const { person } = request;
    if (!person) return reply.code(401).send({ error: 'SIGN_IN_FIRST' });
    if (person.access !== 'OPEN') return reply.code(403).send({ error: person.access });
    if (person.role !== audience) return reply.code(403).send({ error: 'NOT_FOR_YOU' });
  };
}

/** Another website must not be able to send changes with an officer's cookie. */
export async function fromOurSite(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.origin;
  const isJson = request.headers['content-type']?.startsWith('application/json');
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.host || !isJson) {
    return reply.code(403).send({ error: 'WRONG_ORIGIN' });
  }
}
