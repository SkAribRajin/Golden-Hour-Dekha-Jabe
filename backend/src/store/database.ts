import { mkdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export type Row = Record<string, any>;

export interface Database {
  query<T extends Row>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/** Postgres online. Without an address, the same SQL runs in a local folder, or in memory for tests. */
export async function openDatabase(url: string | null, localFolder?: string): Promise<Database> {
  return url ? openPostgres(url) : openLocal(localFolder);
}

async function openPostgres(url: string): Promise<Database> {
  const pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 120_000, keepAlive: true });
  // An idle connection can drop at any time. The pool replaces it, so this must not stop the server.
  pool.on('error', (error) => console.error('Database connection dropped:', error.message));
  // The pool only listens to idle connections. One that is cut while in use would otherwise stop the server.
  pool.on('connect', (client) => client.on('error', () => undefined));
  await connect<pg.PoolClient>(pool).then((client) => client.query(SCHEMA).finally(() => client.release()));
  return {
    query: async <T extends Row>(sql: string, params?: unknown[]) => {
      const client = await connect<pg.PoolClient>(pool);
      let failure: Error | undefined;
      try {
        return (await client.query(sql, params)).rows as T[];
      } catch (error) {
        failure = error as Error;
        throw error;
      } finally {
        // A connection that broke must not be used again. A wrong query does not break it.
        const isOnlyWrong = failure instanceof pg.DatabaseError && failure.severity !== 'FATAL';
        client.release(failure && !isOnlyWrong ? failure : undefined);
      }
    },
    close: () => pool.end(),
  };
}

const NETWORK_DOWN = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL', 'ENETDOWN', 'ETIMEDOUT']);
const KEEP_TRYING_MS = 20_000;
const PAUSE_MS = 300;

/**
 * The network can drop for a few seconds, and then thieves win time if a case has to start again.
 * Trying again is safe here: without a connection, nothing was sent, so nothing can be saved twice.
 */
export async function connect<T>(pool: { connect(): Promise<T> }, keepTryingMs = KEEP_TRYING_MS): Promise<T> {
  const giveUpAt = Date.now() + keepTryingMs;
  for (;;) {
    try {
      return await pool.connect();
    } catch (error) {
      if (!NETWORK_DOWN.has((error as NodeJS.ErrnoException).code ?? '') || Date.now() >= giveUpAt) throw error;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}

async function openLocal(folder?: string): Promise<Database> {
  if (folder) mkdirSync(folder, { recursive: true });
  const local = new PGlite(folder);
  await local.exec(SCHEMA);
  return {
    query: async <T extends Row>(sql: string, params?: unknown[]) => (await local.query<T>(sql, params)).rows,
    close: () => local.close(),
  };
}
