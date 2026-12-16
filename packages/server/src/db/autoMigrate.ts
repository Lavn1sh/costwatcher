import '../config/env';
import { execFileSync } from 'child_process';
import path from 'path';
import { db } from './client';
import { getDeploymentMode } from '../config/runtime';

const MIGRATION_ADVISORY_LOCK_ID = 7042080;

export function shouldAutoMigrate(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.AUTO_MIGRATE?.trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return getDeploymentMode(env) === 'self_hosted';
}

async function runAutoMigrations() {
  if (!shouldAutoMigrate()) {
    console.log('[AutoMigrate] Skipped (AUTO_MIGRATE is disabled).');
    return;
  }

  console.log('[AutoMigrate] Acquiring Postgres advisory lock...');
  const client = await db.getClient();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
    console.log('[AutoMigrate] Running database migrations...');

    const migrationsDir = path.resolve(__dirname, 'migrations');
    const migrateBin = require.resolve('node-pg-migrate/bin/node-pg-migrate.js');

    execFileSync(process.execPath, [migrateBin, '-m', migrationsDir, 'up'], {
      stdio: 'inherit',
      env: process.env,
    });

    console.log('[AutoMigrate] Migrations completed successfully.');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_ID]).catch(() => {});
    client.release();
    await db.close();
  }
}

if (require.main === module) {
  runAutoMigrations().catch((err) => {
    console.error('[AutoMigrate] Migration failed:', err);
    process.exit(1);
  });
}
