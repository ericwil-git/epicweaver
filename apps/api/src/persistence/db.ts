/**
 * PostgreSQL connection pool (Phase 2).
 */

import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { loadConfig } from "../config/index.js";

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!pool) {
    const { databaseUrl } = loadConfig();
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is not configured");
    }
    pool = new Pool({ connectionString: databaseUrl, max: 10 });
  }
  return pool;
}

export async function query<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, params);
  return result.rows;
}

export async function queryOne<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Run a set of statements inside a transaction. */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
