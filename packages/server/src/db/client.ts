import { Pool } from 'pg';
import '../config/env';

function createPool(connectionString: string, maxConnections: number): Pool {
  const useSsl =
    process.env.DATABASE_SSL === 'true' ||
    connectionString.includes('sslmode=require') ||
    connectionString.includes('sslmode=verify');

  return new Pool({
    connectionString,
    max: maxConnections,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  });
}

const databaseUrl = process.env.DATABASE_URL || '';
const primaryMax = parseInt(process.env.DATABASE_POOL_SIZE || '10', 10);
const primaryPool = createPool(databaseUrl, primaryMax);

const readDatabaseUrl = process.env.DATABASE_READ_URL?.trim() || '';
const readMax = parseInt(process.env.DATABASE_READ_POOL_SIZE || String(primaryMax), 10);
const readPool =
  readDatabaseUrl && readDatabaseUrl !== databaseUrl
    ? createPool(readDatabaseUrl, readMax)
    : null;

export const db = {
  query: (text: string, params?: any[]) => primaryPool.query(text, params),
  /**
   * Executes read-only analytical queries against `DATABASE_READ_URL` when configured,
   * transparently falling back to the primary pool otherwise.
   */
  readQuery: (text: string, params?: any[]) => (readPool || primaryPool).query(text, params),
  hasReadReplica: () => Boolean(readPool),
  getClient: () => primaryPool.connect(),
  close: async () => {
    await primaryPool.end();
    if (readPool) {
      await readPool.end();
    }
  },
};
