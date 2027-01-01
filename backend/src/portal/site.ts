import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import serveFiles from '@fastify/static';
import type { FastifyInstance } from 'fastify';

const SITE_FOLDER = fileURLToPath(new URL('../../../frontend/dist', import.meta.url));

/** Serves the built front end. Every page address returns the same file, so a browser refresh works anywhere. */
export async function site(server: FastifyInstance): Promise<void> {
  if (!existsSync(SITE_FOLDER)) return console.log('The front end is not built, so only the API is served');
  await server.register(serveFiles, { root: SITE_FOLDER, wildcard: false });
  server.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/events') && !request.url.startsWith('/assets/');
    return isPage ? reply.sendFile('index.html') : reply.code(404).send({ error: 'NOT_FOUND' });
  });
}
