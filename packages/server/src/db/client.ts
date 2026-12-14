import { Pool } from 'pg';
import '../config/env';

const databaseUrl = process.env.DATABASE_URL || '';
const useSsl =
  process.env.DATABASE_SSL === 'true' ||
  databaseUrl.includes('sslmode=require') ||
  databaseUrl.includes('sslmode=verify');

const pool = new Pool({
  connectionString: databaseUrl,
  max: parseInt(process.env.DATABASE_POOL_SIZE || '10', 10),
  ssl: useSsl ? { rejectUnauthorized: false } : false,
});

export const db = {
  query: (text: string, params?: any[]) => pool.query(text, params),
  getClient: () => pool.connect(),
  close: () => pool.end(),
};
