import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { EncryptionService } from '../services/encryption.service';

export const providersRouter = Router();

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

    const encryptedKey = EncryptionService.encrypt(api_key);

    const result = await db.query(
      `INSERT INTO provider_keys (org_id, team_id, provider, encrypted_key)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id, provider) WHERE team_id IS NULL
       DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, updated_at = now()
       RETURNING id, provider, team_id, created_at, updated_at`,
      [req.user!.orgId, team_id || null, provider, encryptedKey]
    );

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
       return res.json({ data: updateRes.rows[0] });
    }
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Remove a provider
providersRouter.delete('/:id', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    await db.query(
      'DELETE FROM provider_keys WHERE id = $1 AND org_id = $2',
      [req.params.id, req.user!.orgId]
    );
    res.json({ data: { message: 'Provider deleted successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
