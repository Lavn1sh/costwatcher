import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth } from '../middleware/auth';
import { AuthService, AuthUser } from '../services/auth.service';
import { ForecastingService } from '../services/forecasting.service';
import { ReportService } from '../services/report.service';
import { RealtimeService } from '../services/realtime.service';

export const dashboardRoutes = Router();

const isOrgAdmin = (role: string) => role === 'org_admin' || role === 'org_owner';

// GET /api/v1/dashboard/stream — Live SSE stream of incoming proxied requests
// Accepts either Authorization: Bearer <token> or ?token=<short_lived_access_token> for EventSource
dashboardRoutes.get('/stream', async (req, res) => {
  const authHeader = req.headers.authorization;
  const rawToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.split(' ')[1]
      : (req.query.token as string | undefined);

  if (!rawToken) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  let user: AuthUser;
  try {
    user = AuthService.verifyToken(rawToken);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  let allowedTeamIds: Set<string> | null = null;
  if (!isOrgAdmin(user.role)) {
    const memberRes = await db.query('SELECT team_id FROM team_members WHERE user_id = $1', [user.id]);
    allowedTeamIds = new Set(memberRes.rows.map((r: any) => r.team_id));
  }
  const teamFilter = isOrgAdmin(user.role) ? (req.query.team_id as string | undefined) : undefined;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ status: 'live' })}\n\n`);

  const unsubscribe = RealtimeService.subscribe((event) => {
    if (event.org_id !== user.orgId) return;
    if (allowedTeamIds && !allowedTeamIds.has(event.team_id)) return;
    if (teamFilter && event.team_id !== teamFilter) return;
    res.write(`event: usage\ndata: ${JSON.stringify(event)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });
});

dashboardRoutes.use(requireAuth);

const getTeamScope = (req: any, params: any[], prefix = 'd') => {
  if (!isOrgAdmin(req.user.role)) {
    params.push(req.user.id);
    return ` AND ${prefix}.team_id IN (SELECT team_id FROM team_members WHERE user_id = $${params.length})`;
  }
  if (req.query?.team_id) {
    params.push(req.query.team_id);
    return ` AND ${prefix}.team_id = $${params.length}`;
  }
  return '';
};

const getDateRangeClause = (range: string | undefined, column = 'd.date'): string => {
  switch (range) {
    case 'this_month':
      return ` AND ${column} >= date_trunc('month', current_date)::date`;
    case 'last_month':
      return ` AND ${column} >= (date_trunc('month', current_date) - interval '1 month')::date AND ${column} < date_trunc('month', current_date)::date`;
    case 'last_3_months':
      return ` AND ${column} >= (current_date - interval '90 days')::date`;
    case 'all_time':
      return '';
    default:
      return ` AND ${column} >= (current_date - interval '30 days')::date`;
  }
};

const escapeCsvField = (value: unknown): string => {
  const str = String(value ?? '');
  const sanitized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${sanitized.replace(/"/g, '""')}"`;
};

// GET /api/v1/dashboard/cost-over-time
dashboardRoutes.get('/cost-over-time', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    const range = req.query.range as string | undefined;
    let query = `
      SELECT date, SUM(total_cost) as total_cost, SUM(request_count) as request_count, SUM(cache_hits) as cache_hits
      FROM daily_team_cost d
      WHERE d.org_id = $1
    `;
    query += getTeamScope(req, params);
    query += getDateRangeClause(range, 'd.date');
    query += ` GROUP BY date ORDER BY date ASC`;

    const result = await db.readQuery(query, params);
    res.json({ data: { series: result.rows }, error: null, meta: { range: range || 'last_30_days' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/cost-breakdown
dashboardRoutes.get('/cost-breakdown', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    const range = req.query.range as string | undefined;
    const dimension = (req.query.dimension as string) || 'team';

    let query: string;
    if (dimension === 'provider') {
      query = `
        SELECT p.display_name as name, SUM(d.total_cost) as total_cost
        FROM daily_team_cost d
        JOIN providers p ON d.provider_id = p.id
        WHERE d.org_id = $1
      `;
      query += getTeamScope(req, params);
      query += getDateRangeClause(range, 'd.date');
      query += ` GROUP BY p.id, p.display_name ORDER BY total_cost DESC`;
    } else if (dimension === 'model') {
      query = `
        SELECT d.model as name, SUM(d.total_cost) as total_cost
        FROM daily_team_cost d
        WHERE d.org_id = $1
      `;
      query += getTeamScope(req, params);
      query += getDateRangeClause(range, 'd.date');
      query += ` GROUP BY d.model ORDER BY total_cost DESC`;
    } else if (dimension === 'project') {
      query = `
        SELECT COALESCE(p.name, 'Unassigned') as name, COALESCE(SUM(cr.total_cost), 0) as total_cost
        FROM usage_events ue
        LEFT JOIN projects p ON ue.project_id = p.id
        LEFT JOIN cost_records cr ON cr.usage_event_id = ue.id
        WHERE ue.org_id = $1
      `;
      query += getTeamScope(req, params, 'ue');
      query += getDateRangeClause(range, 'ue.created_at::date');
      query += ` GROUP BY COALESCE(p.name, 'Unassigned') ORDER BY total_cost DESC`;
    } else {
      query = `
        SELECT t.name, SUM(d.total_cost) as total_cost
        FROM daily_team_cost d
        JOIN teams t ON d.team_id = t.id
        WHERE d.org_id = $1
      `;
      query += getTeamScope(req, params);
      query += getDateRangeClause(range, 'd.date');
      query += ` GROUP BY t.id, t.name ORDER BY total_cost DESC`;
    }

    const result = await db.readQuery(query, params);
    res.json({ data: { dimension, items: result.rows }, error: null, meta: { range: range || 'last_30_days' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/top-users
dashboardRoutes.get('/top-users', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    const range = req.query.range as string | undefined;
    let query = `
      SELECT d.tag_value as end_user_id, t.name as team_name, COALESCE(SUM(d.total_cost), 0) as cost, SUM(d.request_count) as requests
      FROM daily_tag_cost d
      JOIN teams t ON d.team_id = t.id
      WHERE t.org_id = $1 AND d.tag_key = 'user'
    `;
    query += getTeamScope(req, params, 'd');
    query += getDateRangeClause(range, 'd.date');
    query += ` GROUP BY end_user_id, t.name ORDER BY cost DESC LIMIT 10`;

    const result = await db.readQuery(query, params);
    res.json({ data: { users: result.rows }, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/tags
dashboardRoutes.get('/tags', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    const range = req.query.range as string | undefined;
    let query = `
      SELECT tag_key, tag_value, SUM(total_cost) as total_cost, SUM(request_count) as request_count
      FROM daily_tag_cost d
      WHERE d.org_id = $1
    `;
    query += getTeamScope(req, params, 'd');
    query += getDateRangeClause(range, 'd.date');
    
    // Optional filter by tag_key
    if (req.query.tag_key) {
      params.push(req.query.tag_key);
      query += ` AND d.tag_key = $${params.length}`;
    }

    query += ` GROUP BY tag_key, tag_value ORDER BY tag_key ASC, total_cost DESC`;

    const result = await db.readQuery(query, params);
    res.json({ data: { tags: result.rows }, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/budget-status
dashboardRoutes.get('/budget-status', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `
      SELECT b.id, b.month, b.amount as budget_amount, b.alert_threshold_pct, b.enforcement_mode,
             b.team_id, t.name as team_name,
             COALESCE(SUM(d.total_cost), 0) as current_spend
      FROM budgets b
      JOIN teams t ON b.team_id = t.id
      LEFT JOIN daily_team_cost d ON d.team_id = b.team_id AND date_trunc('month', d.date) = b.month
      WHERE t.org_id = $1 AND b.month = date_trunc('month', now())::date
    `;
    query += getTeamScope(req, params, 'b');
    query += ` GROUP BY b.id, b.month, b.amount, b.alert_threshold_pct, b.enforcement_mode, b.team_id, t.name ORDER BY t.name ASC`;

    const result = await db.readQuery(query, params);
    
    // Add forecasting
    const now = new Date();
    const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    const currentDay = Math.max(1, now.getUTCDate());
    
    const budgets = result.rows.map(row => {
      const currentSpend = Number(row.current_spend);
      const budgetAmount = Number(row.budget_amount);
      const dailyAverage = currentSpend / currentDay;
      const forecastedSpend = dailyAverage * daysInMonth;
      
      return {
        ...row,
        current_spend: currentSpend,
        budget_amount: budgetAmount,
        utilization_pct: budgetAmount > 0 ? (currentSpend / budgetAmount) * 100 : 0,
        forecasted_spend: forecastedSpend,
        forecast_percentage: budgetAmount > 0 ? (forecastedSpend / budgetAmount) * 100 : 0
      };
    });

    res.json({ data: { budgets }, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/usage-events (paginated recent request log)
dashboardRoutes.get('/usage-events', async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || '25', 10) || 25));
    const offset = Math.max(0, parseInt((req.query.offset as string) || '0', 10) || 0);
    const range = req.query.range as string | undefined;
    const provider = req.query.provider as string | undefined;
    const model = req.query.model as string | undefined;
    const projectId = req.query.project_id as string | undefined;

    const params: any[] = [req.user!.orgId];
    let whereClause = `WHERE ue.org_id = $1`;
    whereClause += getTeamScope(req, params, 'ue');
    whereClause += getDateRangeClause(range, 'ue.created_at::date');

    if (provider) {
      params.push(provider);
      whereClause += ` AND p.name = $${params.length}`;
    }
    if (model) {
      params.push(model);
      whereClause += ` AND ue.model = $${params.length}`;
    }
    if (projectId) {
      params.push(projectId);
      whereClause += ` AND ue.project_id = $${params.length}`;
    }

    const countQuery = `
      SELECT COUNT(*)::int as total
      FROM usage_events ue
      JOIN providers p ON ue.provider_id = p.id
      ${whereClause}
    `;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
      SELECT ue.id, ue.created_at, t.name as team_name, proj.name as project_name,
             p.name as provider_name, p.display_name as provider_display_name,
             ue.model, ue.endpoint, ue.input_units, ue.output_units,
             ue.cached_input_units, ue.reasoning_units,
             ue.status_code, ue.latency_ms,
             ue.end_user_id, ue.tags, COALESCE(cr.total_cost, 0) as total_cost
      FROM usage_events ue
      JOIN teams t ON ue.team_id = t.id
      JOIN providers p ON ue.provider_id = p.id
      LEFT JOIN projects proj ON ue.project_id = proj.id
      LEFT JOIN cost_records cr ON cr.usage_event_id = ue.id
      ${whereClause}
      ORDER BY ue.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const [countRes, eventsRes] = await Promise.all([
      db.readQuery(countQuery, params),
      db.readQuery(dataQuery, dataParams),
    ]);

    res.json({
      data: { events: eventsRes.rows },
      error: null,
      meta: {
        total: countRes.rows[0]?.total || 0,
        limit,
        offset,
      },
    });
  } catch (err) {
    console.error('Error fetching usage events:', err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/teams
dashboardRoutes.get('/teams', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `SELECT id, name, slug FROM teams WHERE org_id = $1`;
    if (!isOrgAdmin(req.user!.role)) {
      params.push(req.user!.id);
      query += ` AND id IN (SELECT team_id FROM team_members WHERE user_id = $${params.length})`;
    }

    const result = await db.query(query, params);
    res.json({ data: result.rows, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/export/csv
dashboardRoutes.get('/export/csv', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `
      SELECT d.date, t.name as team_name, p.name as provider_name, d.model, d.total_cost, d.request_count
      FROM daily_team_cost d
      JOIN teams t ON d.team_id = t.id
      JOIN providers p ON d.provider_id = p.id
      WHERE d.org_id = $1
    `;
    query += getTeamScope(req, params);
    query += getDateRangeClause(req.query.range as string | undefined, 'd.date');
    query += ` ORDER BY d.date DESC, t.name ASC`;

    const result = await db.readQuery(query, params);
    
    // Convert to CSV
    const rows = result.rows;
    if (rows.length === 0) {
      return res.status(404).json({ error: 'No data to export' });
    }

    const headers = ['Date', 'Team', 'Provider', 'Model', 'Total Cost', 'Request Count'];
    const csvContent = [
      headers.join(','),
      ...rows.map(row => 
        [
          new Date(row.date).toISOString().split('T')[0],
          escapeCsvField(row.team_name),
          escapeCsvField(row.provider_name),
          escapeCsvField(row.model),
          row.total_cost,
          row.request_count
        ].join(',')
      )
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="costwatcher-report.csv"');
    res.send(csvContent);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/export/pdf
dashboardRoutes.get('/export/pdf', async (req, res) => {
  try {
    const orgId = req.user!.orgId;
    const isAdmin = isOrgAdmin(req.user!.role);
    const scopedUserId = isAdmin ? undefined : req.user!.id;
    const requestedTeamId = isAdmin ? (req.query.team_id as string | undefined) : undefined;

    const totalParams: any[] = [orgId];
    let totalScope = '';
    if (scopedUserId) {
      totalParams.push(scopedUserId);
      totalScope = ` AND d.team_id IN (SELECT team_id FROM team_members WHERE user_id = $${totalParams.length})`;
    } else if (requestedTeamId) {
      totalParams.push(requestedTeamId);
      totalScope = ` AND d.team_id = $${totalParams.length}`;
    }

    const alertParams: any[] = [orgId];
    let alertScope = '';
    if (scopedUserId) {
      alertParams.push(scopedUserId);
      alertScope = ` AND team_id IN (SELECT team_id FROM team_members WHERE user_id = $${alertParams.length})`;
    } else if (requestedTeamId) {
      alertParams.push(requestedTeamId);
      alertScope = ` AND team_id = $${alertParams.length}`;
    }

    // Fetch rich current-month executive metrics for the PDF
    const [orgRes, totalRes, modelsRes, providersRes, teamsRes, alertsRes, forecastRes] = await Promise.all([
      db.query('SELECT name FROM organizations WHERE id = $1', [orgId]),
      db.query(
        `SELECT COALESCE(SUM(d.total_cost), 0) as cost,
                COALESCE(SUM(d.request_count), 0) as reqs,
                COALESCE(SUM(d.cache_hits), 0) as cache_hits
         FROM daily_team_cost d
         WHERE d.org_id = $1 AND d.date >= date_trunc('month', current_date)::date ${totalScope}`,
        totalParams
      ),
      db.query(
        `SELECT d.model, SUM(d.total_cost) as cost, SUM(d.request_count) as request_count
         FROM daily_team_cost d
         WHERE d.org_id = $1 AND d.date >= date_trunc('month', current_date)::date ${totalScope}
         GROUP BY d.model ORDER BY cost DESC LIMIT 8`,
        totalParams
      ),
      db.query(
        `SELECT p.display_name as provider_name, SUM(d.total_cost) as cost, SUM(d.request_count) as request_count
         FROM daily_team_cost d
         JOIN providers p ON d.provider_id = p.id
         WHERE d.org_id = $1 AND d.date >= date_trunc('month', current_date)::date ${totalScope}
         GROUP BY p.id, p.display_name ORDER BY cost DESC`,
        totalParams
      ),
      db.query(
        `SELECT t.name as team_name,
                COALESCE(SUM(d.total_cost), 0) as cost,
                COALESCE(SUM(d.request_count), 0) as request_count,
                MAX(b.amount) as budget_amount
         FROM daily_team_cost d
         JOIN teams t ON d.team_id = t.id
         LEFT JOIN budgets b ON b.team_id = t.id AND b.month = date_trunc('month', current_date)::date
         WHERE d.org_id = $1 AND d.date >= date_trunc('month', current_date)::date ${totalScope}
         GROUP BY t.id, t.name
         ORDER BY cost DESC
         LIMIT 8`,
        totalParams
      ),
      db.query(
        `SELECT severity, title, status, created_at
         FROM alerts
         WHERE org_id = $1 AND status IN ('open', 'acknowledged') ${alertScope}
         ORDER BY created_at DESC
         LIMIT 5`,
        alertParams
      ),
      ForecastingService.getMonthForecast(orgId, requestedTeamId, scopedUserId),
    ]);

    const totalRequests = parseInt(totalRes.rows[0]?.reqs || '0', 10);
    const cacheHits = parseInt(totalRes.rows[0]?.cache_hits || '0', 10);
    const periodLabel = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const scopeLabel = requestedTeamId
      ? (teamsRes.rows[0]?.team_name || 'Selected Team')
      : isAdmin
        ? 'Organization-Wide'
        : 'Assigned Teams';

    const reportData = {
      organizationName: orgRes.rows[0]?.name || 'CostWatcher Organization',
      scopeLabel,
      periodLabel,
      totalSpend: parseFloat(totalRes.rows[0]?.cost || '0'),
      totalRequests,
      cacheHitRate: totalRequests > 0 ? (cacheHits / totalRequests) * 100 : 0,
      topModels: modelsRes.rows,
      providers: providersRes.rows,
      topTeams: teamsRes.rows,
      activeAlerts: alertsRes.rows,
      forecastedSpend: forecastRes.projectedTotal,
    };

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="costwatcher-finops-report.pdf"');

    ReportService.generatePDF(res, reportData);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

dashboardRoutes.get('/forecast', async (req, res) => {
  try {
    const scopedUserId = isOrgAdmin(req.user!.role) ? undefined : req.user!.id;
    const requestedTeamId = isOrgAdmin(req.user!.role) ? (req.query.team_id as string | undefined) : undefined;
    const forecastData = await ForecastingService.getMonthForecast(req.user!.orgId, requestedTeamId, scopedUserId);
    res.json({ data: forecastData });
  } catch (err) {
    console.error('Forecast fetch error:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});
