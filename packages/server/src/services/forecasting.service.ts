import { db } from '../db/client';

export class ForecastingService {
  /**
   * Generates a daily forecast until the end of the current month.
   * Returns both remaining projected spend and total projected month-end spend (MTD + remaining).
   */
  static async getMonthForecast(orgId: string, teamId?: string, userIdForTeamScope?: string) {
    const today = new Date();
    const year = today.getUTCFullYear();
    const month = today.getUTCMonth();
    
    // Number of days in the current month (UTC)
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const currentDay = today.getUTCDate();
    const monthStart = new Date(Date.UTC(year, month, 1)).toISOString().split('T')[0];

    // 1. Fetch daily spend for the last 30 days
    let query = `
      SELECT date, SUM(total_cost) as daily_cost
      FROM daily_team_cost
      WHERE org_id = $1 AND date >= current_date - interval '30 days'
    `;
    const params: any[] = [orgId];
    if (userIdForTeamScope) {
      params.push(userIdForTeamScope);
      query += ` AND team_id IN (SELECT team_id FROM team_members WHERE user_id = $${params.length})`;
    } else if (teamId) {
      params.push(teamId);
      query += ` AND team_id = $${params.length}`;
    }
    query += ` GROUP BY date ORDER BY date ASC`;

    const res = await db.query(query, params);
    const data = res.rows.map(r => ({
      dateStr: new Date(r.date).toISOString().split('T')[0],
      cost: parseFloat(r.daily_cost)
    }));

    const monthToDateSpend = data
      .filter(d => d.dateStr >= monthStart)
      .reduce((sum, d) => sum + d.cost, 0);

    if (data.length < 3) {
      return { forecast: [], projectedTotal: monthToDateSpend, monthToDateSpend, remainingProjected: 0 };
    }

    // 2. Simple Linear Regression to find trend
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    const n = data.length;
    
    data.forEach((d, i) => {
      sumX += i;
      sumY += d.cost;
      sumXY += i * d.cost;
      sumXX += i * i;
    });

    const denominator = n * sumXX - sumX * sumX;
    const m = denominator !== 0 ? (n * sumXY - sumX * sumY) / denominator : 0;

    // 3. Simple Exponential Smoothing (SES) for recent weighting
    const alpha = 0.3; 
    let smoothed = data[0].cost;
    for (let i = 1; i < data.length; i++) {
      smoothed = alpha * data[i].cost + (1 - alpha) * smoothed;
    }

    // 4. Project forward until end of month
    let remainingProjected = 0;
    const forecastPoints = [];
    let lastSmoothed = smoothed;

    for (let day = currentDay + 1; day <= daysInMonth; day++) {
      const projectedCost = Math.max(0, lastSmoothed + m);
      lastSmoothed = projectedCost;

      const forecastDate = new Date(Date.UTC(year, month, day));
      forecastPoints.push({
        date: forecastDate.toISOString().split('T')[0],
        forecasted_cost: parseFloat(projectedCost.toFixed(2))
      });
      remainingProjected += projectedCost;
    }

    const projectedTotal = parseFloat((monthToDateSpend + remainingProjected).toFixed(2));
    return {
      forecast: forecastPoints,
      projectedTotal,
      monthToDateSpend: parseFloat(monthToDateSpend.toFixed(2)),
      remainingProjected: parseFloat(remainingProjected.toFixed(2)),
    };
  }
}
