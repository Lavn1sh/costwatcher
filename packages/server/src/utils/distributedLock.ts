import crypto from 'crypto';
import { connection as redis } from '../jobs/queue';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

/**
 * Acquires a Redis distributed lock (`SET cw:lock:<name> <token> PX <ttlMs> NX`) before running `fn`,
 * and releases it atomically via compare-and-delete Lua script in `finally`.
 *
 * Prevents duplicate cron executions when scaling workers across multiple replicas.
 */
export async function withDistributedLock<T>(
  lockName: string,
  ttlMs: number,
  fn: () => Promise<T>
): Promise<{ acquired: boolean; result?: T }> {
  const key = `cw:lock:${lockName}`;
  const token = `${process.pid}-${crypto.randomBytes(12).toString('hex')}`;

  let acquired: string | null;
  try {
    acquired = await redis.set(key, token, 'PX', ttlMs, 'NX');
  } catch (err) {
    console.error(`[DistributedLock] Redis error acquiring lock ${lockName}, skipping cycle:`, err);
    return { acquired: false };
  }

  if (acquired !== 'OK') {
    return { acquired: false };
  }

  try {
    const result = await fn();
    return { acquired: true, result };
  } finally {
    await redis.eval(RELEASE_LOCK_LUA, 1, key, token).catch(() => {});
  }
}
