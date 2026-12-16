import '../config/env';
import { db } from '../db/client';
import { EncryptionService } from '../services/encryption.service';

/**
 * Re-encrypts all `provider_connections.api_key_encrypted` records inside a single transaction.
 *
 * Usage:
 *   OLD_ENCRYPTION_KEY=<old> NEW_ENCRYPTION_KEY=<new> npm run key:rotate --workspace=@costwatcher/server
 *   OLD_ENCRYPTION_KEY=<old> NEW_ENCRYPTION_KEY=<new> npm run key:rotate --workspace=@costwatcher/server -- --dry-run
 */
export async function rotateProviderEncryptionKeys(
  oldKey: string,
  newKey: string,
  dryRun = false
): Promise<{ total: number; rotated: number }> {
  if (!oldKey || !newKey) {
    throw new Error('Both OLD_ENCRYPTION_KEY and NEW_ENCRYPTION_KEY must be provided.');
  }
  if (oldKey === newKey) {
    throw new Error('NEW_ENCRYPTION_KEY must differ from OLD_ENCRYPTION_KEY.');
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      'SELECT id, provider, api_key_encrypted FROM provider_connections ORDER BY created_at ASC FOR UPDATE'
    );

    let rotated = 0;
    for (const row of res.rows) {
      const plaintext = EncryptionService.decryptWithKey(row.api_key_encrypted, oldKey);
      const reEncrypted = EncryptionService.encryptWithKey(plaintext, newKey);

      if (!dryRun) {
        await client.query(
          'UPDATE provider_connections SET api_key_encrypted = $1, updated_at = now() WHERE id = $2',
          [reEncrypted, row.id]
        );
      }
      rotated++;
    }

    if (dryRun) {
      await client.query('ROLLBACK');
    } else {
      await client.query('COMMIT');
    }

    return { total: res.rows.length, rotated };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const oldKey = process.env.OLD_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || '';
  const newKey = process.env.NEW_ENCRYPTION_KEY || '';

  rotateProviderEncryptionKeys(oldKey, newKey, dryRun)
    .then(({ total, rotated }) => {
      console.log(
        dryRun
          ? `[KeyRotate] Dry run verified ${rotated}/${total} provider key(s). No changes written.`
          : `[KeyRotate] Successfully rotated ${rotated}/${total} provider key(s). Update ENCRYPTION_KEY in your environment and restart CostWatcher.`
      );
      return db.close();
    })
    .catch(async (err) => {
      console.error('[KeyRotate] Rotation failed (rolled back):', err.message || err);
      await db.close().catch(() => {});
      process.exit(1);
    });
}
