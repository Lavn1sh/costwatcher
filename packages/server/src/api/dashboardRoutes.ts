import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth } from '../middleware/auth';
import { ForecastingService } from '../services/forecasting.service';
import { ReportService } from '../services/report.service';

export const dashboardRoutes = Router();

dashboardRoutes.use(requireAuth);

const getTeamScope = (req: any, params: any[], prefix = 'd') => {
  if (req.user.role !== 'org_admin' && req.user.role !== 'org_owner' && req.user.teamId) {
    params.push(req.user.teamId);
    return ` AND ${prefix}.team_id = $${params.length}`;
  }
  return '';
};

// GET /api/v1/dashboard/cost-over-time
dashboardRoutes.get('/cost-over-time', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `
      SELECT date, SUM(total_cost) as total_cost, SUM(request_count) as request_count, SUM(cache_hits) as cache_hits
      FROM daily_team_cost d
      WHERE d.org_id = $1
    `;
    query += getTeamScope(req, params);
    query += ` GROUP BY date ORDER BY date ASC LIMIT 30`;

    const result = await db.query(query, params);
    res.json({ data: { series: result.rows }, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/cost-breakdown
dashboardRoutes.get('/cost-breakdown', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `
      SELECT t.name, SUM(d.total_cost) as total_cost
      FROM daily_team_cost d
      JOIN teams t ON d.team_id = t.id
      WHERE d.org_id = $1
    `;
    query += getTeamScope(req, params);
    query += ` GROUP BY t.id, t.name ORDER BY total_cost DESC`;

    const result = await db.query(query, params);
    res.json({ data: { dimension: 'team', items: result.rows }, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/dashboard/top-users
dashboardRoutes.get('/top-users', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `
      SELECT d.tag_value as end_user_id, t.name as team_name, COALESCE(SUM(d.total_cost), 0) as cost, SUM(d.request_count) as requests
      FROM daily_tag_cost d
      JOIN teams t ON d.team_id = t.id
      WHERE t.org_id = $1 AND d.tag_key = 'user' AND d.date >= (now() - interval '30 days')
    `;
    
    if (req.user!.role !== 'org_admin' && req.user!.role !== 'org_owner' && req.user!.teamId) {
      params.push(req.user!.teamId);
      query += ` AND d.team_id = $${params.length}`;
    }
    
    query += ` GROUP BY end_user_id, t.name ORDER BY cost DESC LIMIT 10`;

    const result = await db.query(query, params);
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
    let query = `
      SELECT tag_key, tag_value, SUM(total_cost) as total_cost, SUM(request_count) as request_count
      FROM daily_tag_cost d
      WHERE d.org_id = $1
    `;
    query += getTeamScope(req, params, 'd');
    
    // Optional filter by tag_key
    if (req.query.tag_key) {
      params.push(req.query.tag_key);
      query += ` AND d.tag_key = $${params.length}`;
    }

    query += ` GROUP BY tag_key, tag_value ORDER BY tag_key ASC, total_cost DESC`;

    const result = await db.query(query, params);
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
      SELECT b.month, b.amount as budget_amount, b.team_id, t.name as team_name,
             COALESCE(SUM(d.total_cost), 0) as current_spend
      FROM budgets b
      JOIN teams t ON b.team_id = t.id
      LEFT JOIN daily_team_cost d ON d.team_id = b.team_id AND date_trunc('month', d.date) = b.month
      WHERE t.org_id = $1 AND b.month = date_trunc('month', now())::date
    `;
    query += getTeamScope(req, params, 'b');
    query += ` GROUP BY b.month, b.amount, b.team_id, t.name`;

    const result = await db.query(query, params);
    
    // Add forecasting
    const now = new Date();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const currentDay = now.getDate();
    
    const budgets = result.rows.map(row => {
      const currentSpend = Number(row.current_spend);
      const budgetAmount = Number(row.budget_amount);
      const dailyAverage = currentDay > 0 ? currentSpend / currentDay : 0;
      const forecastedSpend = dailyAverage * daysInMonth;
      
      return {
        ...row,
        current_spend: currentSpend,
        budget_amount: budgetAmount,
        forecasted_spend: forecastedSpend,
        forecast_percentage: (forecastedSpend / budgetAmount) * 100
      };
    });

    res.json({ data: { budgets }, error: null, meta: {} });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

// GET /api/v1/teams
dashboardRoutes.get('/teams', async (req, res) => {
  try {
    const params: any[] = [req.user!.orgId];
    let query = `SELECT id, name, slug FROM teams WHERE org_id = $1`;
    if (req.user!.role !== 'org_admin' && req.user!.teamId) {
      params.push(req.user!.teamId);
      query += ` AND id = $${params.length}`;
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
    query += ` ORDER BY d.date DESC, t.name ASC`;

    const result = await db.query(query, params);
    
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
          row.date.toISOString().split('T')[0],
          `"${row.team_name}"`,
          `"${row.provider_name}"`,
          `"${row.model}"`,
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
    const teamId = (req.user!.role !== 'org_admin' && req.user!.role !== 'org_owner') ? req.user!.teamId : undefined;

    // Fetch data for the PDF
    const [totalRes, modelsRes, teamsRes, forecastRes] = await Promise.all([
      db.query(
        `SELECT SUM(total_cost) as cost, SUM(request_count) as reqs FROM daily_team_cost WHERE org_id = $1 ${teamId ? 'AND team_id = $2' : ''}`, 
        teamId ? [orgId, teamId] : [orgId]
      ),
      db.query(
        `SELECT model, SUM(total_cost) as cost, SUM(request_count) as request_count FROM daily_team_cost WHERE org_id = $1 ${teamId ? 'AND team_id = $2' : ''} GROUP BY model ORDER BY cost DESC LIMIT 5`,
        teamId ? [orgId, teamId] : [orgId]
      ),
      db.query(
        `SELECT t.name as team_name, SUM(d.total_cost) as cost, SUM(d.request_count) as request_count FROM daily_team_cost d JOIN teams t ON d.team_id = t.id WHERE d.org_id = $1 GROUP BY t.name ORDER BY cost DESC LIMIT 5`,
        [orgId]
      ),
      ForecastingService.getMonthForecast(orgId, teamId)
    ]);

    const reportData = {
      totalSpend: parseFloat(totalRes.rows[0]?.cost || '0'),
      totalRequests: parseInt(totalRes.rows[0]?.reqs || '0'),
      topModels: modelsRes.rows,
      topTeams: teamId ? [] : teamsRes.rows,
      forecastedSpend: forecastRes.projectedTotal
    };

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="costwatcher-report.pdf"');
    
    ReportService.generatePDF(res, reportData);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { message: 'Internal Server Error' } });
  }
});

dashboardRoutes.get('/forecast', async (req, res) => {
  try {
    const teamId = (req.user!.role !== 'org_admin' && req.user!.role !== 'org_owner') ? req.user!.teamId : undefined;
    const forecastData = await ForecastingService.getMonthForecast(req.user!.orgId, teamId);
    res.json({ data: forecastData });
  } catch (err) {
    console.error('Forecast fetch error:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});
