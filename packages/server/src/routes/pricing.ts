import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { AuditService } from '../services/audit.service';

export const pricingRouter = Router();

pricingRouter.use(requireAuth);

const ALLOWED_UNIT_TYPES = ['token', 'message', 'minute', 'segment'];

function resolvePerUnitPrice(perUnit: unknown, perMillion: unknown): number | null {
  if (perMillion !== undefined && perMillion !== null && perMillion !== '') {
    const val = Number(perMillion);
    if (!Number.isFinite(val) || val < 0) return null;
    return Number((val / 1_000_000).toFixed(12));
  }
  if (perUnit !== undefined && perUnit !== null && perUnit !== '') {
    const val = Number(perUnit);
    if (!Number.isFinite(val) || val < 0) return null;
    return val;
  }
  return null;
}

// GET /api/v1/pricing-rules
pricingRouter.get('/', async (req, res) => {
  try {
    const providerFilter = req.query.provider as string | undefined;
    const includeExpired = req.query.include_expired === 'true';

    const params: any[] = [];
    let query = `
      SELECT pr.id, pr.provider_id, p.name as provider_name, p.display_name as provider_display_name,
             pr.model, pr.unit_type, pr.input_price_per_unit, pr.output_price_per_unit,
             pr.cached_input_price_per_unit, pr.effective_from, pr.effective_to, pr.created_at
      FROM pricing_rules pr
      JOIN providers p ON pr.provider_id = p.id
      WHERE 1=1
    `;

    if (providerFilter) {
      params.push(providerFilter);
      query += ` AND p.name = $${params.length}`;
    }

    if (!includeExpired) {
      query += ` AND (pr.effective_to IS NULL OR pr.effective_to > current_date)`;
    }

    query += ` ORDER BY p.name ASC, pr.model ASC, pr.effective_from DESC`;

    const [rulesRes, providersRes] = await Promise.all([
      db.query(query, params),
      db.query(`SELECT id, name, display_name, base_url FROM providers WHERE is_active = true ORDER BY name ASC`),
    ]);

    res.json({
      data: {
        rules: rulesRes.rows,
        providers: providersRes.rows,
      },
      error: null,
      meta: {},
    });
  } catch (err) {
    console.error('Error fetching pricing rules:', err);
    res.status(500).json({ error: 'Failed to fetch pricing rules' });
  }
});

// POST /api/v1/pricing-rules
pricingRouter.post('/', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const {
      provider,
      provider_id,
      model,
      unit_type = 'token',
      input_price_per_unit,
      output_price_per_unit,
      cached_input_price_per_unit,
      input_price_per_million,
      output_price_per_million,
      cached_input_price_per_million,
      effective_from,
      effective_to = null,
    } = req.body;

    const trimmedModel = typeof model === 'string' ? model.trim() : '';
    if (!trimmedModel || (!provider && !provider_id)) {
      return res.status(400).json({ error: 'provider (or provider_id) and model are required' });
    }
    if (!ALLOWED_UNIT_TYPES.includes(unit_type)) {
      return res.status(400).json({ error: `unit_type must be one of: ${ALLOWED_UNIT_TYPES.join(', ')}` });
    }

    const inputPrice = resolvePerUnitPrice(input_price_per_unit, input_price_per_million);
    const outputPrice = resolvePerUnitPrice(output_price_per_unit, output_price_per_million);
    const cachedInputPrice =
      cached_input_price_per_unit !== undefined || cached_input_price_per_million !== undefined
        ? resolvePerUnitPrice(cached_input_price_per_unit, cached_input_price_per_million)
        : 0;
    if (inputPrice === null || outputPrice === null || cachedInputPrice === null) {
      return res.status(400).json({ error: 'Valid non-negative input, cached input, and output prices are required' });
    }

    let resolvedProviderId = provider_id;
    let resolvedProviderName = provider;
    if (!resolvedProviderId) {
      const provRes = await db.query('SELECT id, name FROM providers WHERE name = $1', [provider]);
      if (provRes.rows.length === 0) {
        return res.status(404).json({ error: `Unknown provider '${provider}'` });
      }
      resolvedProviderId = provRes.rows[0].id;
      resolvedProviderName = provRes.rows[0].name;
    } else {
      const provRes = await db.query('SELECT id, name FROM providers WHERE id = $1', [resolvedProviderId]);
      if (provRes.rows.length === 0) {
        return res.status(404).json({ error: 'Provider not found' });
      }
      resolvedProviderName = provRes.rows[0].name;
    }

    const effectiveFromDate = effective_from || new Date().toISOString().split('T')[0];

    const result = await db.query(
      `INSERT INTO pricing_rules (
         provider_id, model, unit_type, input_price_per_unit, output_price_per_unit,
         cached_input_price_per_unit, effective_from, effective_to
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        resolvedProviderId,
        trimmedModel,
        unit_type,
        inputPrice,
        outputPrice,
        cachedInputPrice,
        effectiveFromDate,
        effective_to || null,
      ]
    );

    await AuditService.log(
      req.user!.orgId,
      req.user!.id,
      'pricing_rule_created',
      'pricing_rule',
      result.rows[0].id,
      {
        provider: resolvedProviderName,
        model: trimmedModel,
        input_price_per_unit: inputPrice,
        output_price_per_unit: outputPrice,
        effective_from: effectiveFromDate,
      }
    );

    res.status(201).json({ data: result.rows[0], error: null, meta: {} });
  } catch (err) {
    console.error('Error creating pricing rule:', err);
    res.status(500).json({ error: 'Failed to create pricing rule' });
  }
});

// PUT /api/v1/pricing-rules/:id
pricingRouter.put('/:id', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const {
      input_price_per_unit,
      output_price_per_unit,
      cached_input_price_per_unit,
      input_price_per_million,
      output_price_per_million,
      cached_input_price_per_million,
      effective_from,
      effective_to,
    } = req.body;

    const existingRes = await db.query('SELECT * FROM pricing_rules WHERE id = $1', [req.params.id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Pricing rule not found' });
    }
    const existing = existingRes.rows[0];

    const nextInputPrice =
      input_price_per_unit !== undefined || input_price_per_million !== undefined
        ? resolvePerUnitPrice(input_price_per_unit, input_price_per_million)
        : Number(existing.input_price_per_unit);
    const nextOutputPrice =
      output_price_per_unit !== undefined || output_price_per_million !== undefined
        ? resolvePerUnitPrice(output_price_per_unit, output_price_per_million)
        : Number(existing.output_price_per_unit);
    const nextCachedInputPrice =
      cached_input_price_per_unit !== undefined || cached_input_price_per_million !== undefined
        ? resolvePerUnitPrice(cached_input_price_per_unit, cached_input_price_per_million)
        : Number(existing.cached_input_price_per_unit || 0);

    if (nextInputPrice === null || nextOutputPrice === null || nextCachedInputPrice === null) {
      return res.status(400).json({ error: 'Invalid input, cached input, or output price' });
    }

    const nextEffectiveFrom = effective_from !== undefined ? effective_from : existing.effective_from;
    const nextEffectiveTo = effective_to !== undefined ? (effective_to || null) : existing.effective_to;

    const updatedRes = await db.query(
      `UPDATE pricing_rules
       SET input_price_per_unit = $1,
           output_price_per_unit = $2,
           cached_input_price_per_unit = $3,
           effective_from = $4,
           effective_to = $5
       WHERE id = $6
       RETURNING *`,
      [nextInputPrice, nextOutputPrice, nextCachedInputPrice, nextEffectiveFrom, nextEffectiveTo, req.params.id]
    );

    await AuditService.log(
      req.user!.orgId,
      req.user!.id,
      'pricing_rule_updated',
      'pricing_rule',
      req.params.id,
      {
        model: existing.model,
        input_price_per_unit: nextInputPrice,
        output_price_per_unit: nextOutputPrice,
        effective_to: nextEffectiveTo,
      }
    );

    res.json({ data: updatedRes.rows[0], error: null, meta: {} });
  } catch (err) {
    console.error('Error updating pricing rule:', err);
    res.status(500).json({ error: 'Failed to update pricing rule' });
  }
});

// DELETE /api/v1/pricing-rules/:id
pricingRouter.delete('/:id', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const existingRes = await db.query('SELECT id, model FROM pricing_rules WHERE id = $1', [req.params.id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Pricing rule not found' });
    }

    // Protect historical cost_records from ON DELETE CASCADE wipe
    const refCheck = await db.query('SELECT 1 FROM cost_records WHERE pricing_rule_id = $1 LIMIT 1', [req.params.id]);
    if ((refCheck.rowCount ?? 0) > 0) {
      return res.status(409).json({
        error: 'Pricing rule is referenced by historical cost records. Retire it by setting an effective_to date instead.',
      });
    }

    await db.query('DELETE FROM pricing_rules WHERE id = $1', [req.params.id]);

    await AuditService.log(
      req.user!.orgId,
      req.user!.id,
      'pricing_rule_deleted',
      'pricing_rule',
      req.params.id,
      { model: existingRes.rows[0].model }
    );

    res.json({ data: { message: 'Pricing rule deleted' }, error: null, meta: {} });
  } catch (err) {
    console.error('Error deleting pricing rule:', err);
    res.status(500).json({ error: 'Failed to delete pricing rule' });
  }
});
