import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { EncryptionService } from '../services/encryption.service';
import { AuditService } from '../services/audit.service';
import { ProxyConfigCache } from '../proxy/proxyCache';

export const providersRouter = Router();

export const SUPPORTED_PROVIDERS = [
  'openai',
  'anthropic',
  'gemini',
  'groq',
  'openrouter',
  'together',
  'deepseek',
  'custom',
];

function isBlockedPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '::1' || h === '[::1]' || h === 'metadata.google.internal') return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h) || /^0\./.test(h)) return true;
  const match172 = /^172\.(\d+)\./.exec(h);
  if (match172 && Number(match172[1]) >= 16 && Number(match172[1]) <= 31) return true;
  return false;
}

function validateCustomBaseUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const allowPrivate = process.env.ALLOW_PRIVATE_PROVIDER_URLS === 'true';
    if (parsed.protocol !== 'https:' && !(allowPrivate && parsed.protocol === 'http:')) {
      return null;
    }
    if (!allowPrivate && isBlockedPrivateHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

providersRouter.use(requireAuth);

// Get connected providers (keys are not returned)
providersRouter.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, provider, team_id, custom_base_url, created_at, updated_at 
       FROM provider_keys 
       WHERE org_id = $1
       ORDER BY provider ASC`,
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
    const { provider, api_key, team_id, custom_base_url } = req.body;
    if (!provider || !api_key) {
      return res.status(400).json({ error: 'Provider and api_key are required' });
    }
    if (!SUPPORTED_PROVIDERS.includes(provider)) {
      return res.status(400).json({ error: `Unsupported provider. Must be one of: ${SUPPORTED_PROVIDERS.join(', ')}` });
    }

    let normalizedBaseUrl: string | null = null;
    if (custom_base_url && typeof custom_base_url === 'string' && custom_base_url.trim()) {
      normalizedBaseUrl = validateCustomBaseUrl(custom_base_url);
      if (!normalizedBaseUrl) {
        return res.status(400).json({
          error: 'Invalid custom_base_url. Must be a valid public HTTPS URL (set ALLOW_PRIVATE_PROVIDER_URLS=true for local/private gateways).',
        });
      }
    } else if (provider === 'custom') {
      return res.status(400).json({ error: 'custom_base_url is required when provider is "custom"' });
    }

    if (team_id) {
      const teamCheck = await db.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [team_id, req.user!.orgId]);
      if (teamCheck.rowCount === 0) {
        return res.status(404).json({ error: 'Team not found in organization' });
      }
    }

    const encryptedKey = EncryptionService.encrypt(api_key);

    const result = await db.query(
      `INSERT INTO provider_keys (org_id, team_id, provider, encrypted_key, custom_base_url)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, provider) WHERE team_id IS NULL
       DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, custom_base_url = EXCLUDED.custom_base_url, updated_at = now()
       RETURNING id, provider, team_id, custom_base_url, created_at, updated_at`,
      [req.user!.orgId, team_id || null, provider, encryptedKey, normalizedBaseUrl]
    );

    await ProxyConfigCache.invalidateProviderKey(req.user!.orgId, provider);

    await AuditService.log(req.user!.orgId, req.user!.id, 'provider_key_connected', 'provider_key', result.rows[0].id, {
      provider,
      team_id: team_id || null,
      custom_base_url: normalizedBaseUrl,
    });

    res.json({ data: result.rows[0] });
  } catch (err: any) {
    // Handle the other unique constraint (org_id, team_id, provider)
    if (err.code === '23505') {
      const { provider, api_key, team_id, custom_base_url } = req.body;
      const normalizedBaseUrl =
        custom_base_url && typeof custom_base_url === 'string' && custom_base_url.trim()
          ? validateCustomBaseUrl(custom_base_url)
          : null;
      const updateRes = await db.query(
        `UPDATE provider_keys SET encrypted_key = $1, custom_base_url = $2, updated_at = now() 
         WHERE org_id = $3 AND team_id = $4 AND provider = $5 
         RETURNING id, provider, team_id, custom_base_url, created_at, updated_at`,
        [EncryptionService.encrypt(api_key), normalizedBaseUrl, req.user!.orgId, team_id, provider]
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
