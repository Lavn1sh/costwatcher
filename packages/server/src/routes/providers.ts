import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { EncryptionService } from '../services/encryption.service';
import { AuditService } from '../services/audit.service';
import { ProxyConfigCache } from '../proxy/proxyCache';

export const providersRouter = Router();

const SUPPORTED_PROVIDERS = ['openai', 'anthropic', 'gemini', 'groq'];

providersRouter.use(requireAuth);

// Get connected providers (keys are not returned)
providersRouter.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, provider, team_id, created_at, updated_at 
       FROM provider_keys 
       WHERE org_id = $1`,
      [req.user!.orgId]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Connect a new provider
providersRouter.post('/', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const { provider, api_key, team_id } = req.body;
    if (!provider || !api_key) {
      return res.status(400).json({ error: 'Provider and api_key are required' });
    }
    if (!SUPPORTED_PROVIDERS.includes(provider)) {
      return res.status(400).json({ error: `Unsupported provider. Must be one of: ${SUPPORTED_PROVIDERS.join(', ')}` });
    }
    if (team_id) {
      const teamCheck = await db.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [team_id, req.user!.orgId]);
      if (teamCheck.rowCount === 0) {
        return res.status(404).json({ error: 'Team not found in organization' });
      }
    }

    const encryptedKey = EncryptionService.encrypt(api_key);

    const result = await db.query(
      `INSERT INTO provider_keys (org_id, team_id, provider, encrypted_key)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id, provider) WHERE team_id IS NULL
       DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, updated_at = now()
       RETURNING id, provider, team_id, created_at, updated_at`,
      [req.user!.orgId, team_id || null, provider, encryptedKey]
    );

    await ProxyConfigCache.invalidateProviderKey(req.user!.orgId, provider);

    await AuditService.log(req.user!.orgId, req.user!.id, 'provider_key_connected', 'provider_key', result.rows[0].id, {
      provider,
      team_id: team_id || null,
    });

    res.json({ data: result.rows[0] });
  } catch (err: any) {
    // Handle the other unique constraint (org_id, team_id, provider)
    if (err.code === '23505') {
      const { provider, api_key, team_id } = req.body;
      const updateRes = await db.query(
        `UPDATE provider_keys SET encrypted_key = $1, updated_at = now() 
         WHERE org_id = $2 AND team_id = $3 AND provider = $4 
         RETURNING id, provider, team_id, created_at, updated_at`,
        [EncryptionService.encrypt(api_key), req.user!.orgId, team_id, provider]
      );
      await ProxyConfigCache.invalidateProviderKey(req.user!.orgId, provider);
      await AuditService.log(req.user!.orgId, req.user!.id, 'provider_key_updated', 'provider_key', updateRes.rows[0]?.id || null, {
        provider,
        team_id,
      });
      return res.json({ data: updateRes.rows[0] });
    }
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Remove a provider
providersRouter.delete('/:id', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const delRes = await db.query(
      'DELETE FROM provider_keys WHERE id = $1 AND org_id = $2 RETURNING id, provider',
      [req.params.id, req.user!.orgId]
    );
    if (delRes.rowCount === 0) {
      return res.status(404).json({ error: 'Provider key not found' });
    }
    await ProxyConfigCache.invalidateProviderKey(req.user!.orgId, delRes.rows[0].provider);
    await AuditService.log(req.user!.orgId, req.user!.id, 'provider_key_deleted', 'provider_key', delRes.rows[0].id, {
      provider: delRes.rows[0].provider,
    });
    res.json({ data: { message: 'Provider deleted successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
