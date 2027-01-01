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
  const pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 10_000 });
  // An idle connection can drop at any time. The pool replaces it, so this must not stop the server.
  pool.on('error', (error) => console.error('Database connection dropped:', error.message));
  await pool.query(SCHEMA);
  return {
    query: async <T extends Row>(sql: string, params?: unknown[]) => (await pool.query(sql, params)).rows as T[],
    close: () => pool.end(),
  };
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
