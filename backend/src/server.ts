import { createHash, timingSafeEqual } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { cityEventSchema, type CityEvent } from './city/types.ts';
import type { Run } from './store/event-store.ts';

interface ServerParts {
  cityKey: string;
  saveEvent(event: CityEvent): Promise<Run>;
  wake(run: Run): void;
}

export function buildServer({ cityKey, saveEvent, wake }: ServerParts): FastifyInstance {
  // One proxy stands in front of us online. Trusting exactly one gives the visitor's real address for rate limits.
  const server = Fastify({ bodyLimit: 5 * 1024 * 1024, trustProxy: (_address: string, hop: number) => hop === 0 });

  server.get('/health', async () => ({ status: 'ok' }));

  /** Save first, answer 200, work afterwards. A saved event survives a crash. */
  server.post('/events', async (request, reply) => {
    if (!sameSecret(request.headers.authorization ?? '', `Bearer ${cityKey}`)) {
      return reply.code(401).send({ error: 'WRONG_KEY' });
    }
    const parsed = cityEventSchema.safeParse(request.body);
    if (!parsed.success) {
      console.error('Event not understood:', parsed.error.issues.map((issue) => issue.path.join('.')).join(', '));
      return reply.code(400).send({ error: 'INVALID_EVENT' });
    }
    if (parsed.data.kind !== 'CONNECTION_CHECK') wake(await saveEvent(parsed.data));
    return { received: true };
  });

  return server;
}

/** Compares hashes, so the time taken says nothing about the key. */
function sameSecret(given: string, expected: string): boolean {
  const hash = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(hash(given), hash(expected));
}
