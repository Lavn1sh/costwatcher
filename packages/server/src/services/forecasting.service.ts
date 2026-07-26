import { db } from '../db/client';

export class ForecastingService {
  /**
   * Generates a daily forecast until the end of the current month.
   */
  static async getMonthForecast(orgId: string, teamId?: string) {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    
    // Number of days in the current month
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const currentDay = today.getDate();

    // 1. Fetch daily spend for the last 30 days
    let query = `
      SELECT date, SUM(total_cost) as daily_cost
      FROM daily_team_cost
      WHERE org_id = $1 AND date >= current_date - interval '30 days'
    `;
    const params: any[] = [orgId];
    if (teamId) {
      query += ` AND team_id = $2`;
      params.push(teamId);
    }
    query += ` GROUP BY date ORDER BY date ASC`;

    const res = await db.query(query, params);
    const data = res.rows.map(r => ({
      date: new Date(r.date),
      cost: parseFloat(r.daily_cost)
    }));

    if (data.length < 3) {
      return { forecast: [], projectedTotal: 0 }; // Not enough data
    }

    // 2. Simple Linear Regression to find trend
    // y = mx + b
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    const n = data.length;
    
    data.forEach((d, i) => {
      sumX += i;
      sumY += d.cost;
      sumXY += i * d.cost;
      sumXX += i * i;
    });

    const m = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    const b = (sumY - m * sumX) / n;

    // 3. Simple Exponential Smoothing (SES) for recent weighting
    // alpha determines how much weight to give recent observations
    const alpha = 0.3; 
    let smoothed = data[0].cost;
    for (let i = 1; i < data.length; i++) {
      smoothed = alpha * data[i].cost + (1 - alpha) * smoothed;
    }

    // 4. Project forward until end of month
    // We combine the base smoothed value with the trend (m)
    let projectedTotal = 0;
    const forecastPoints = [];
    
    let currentTrendX = n; 
    let lastSmoothed = smoothed;

    for (let day = currentDay + 1; day <= daysInMonth; day++) {
      const projectedCost = Math.max(0, lastSmoothed + (m * 1.5)); // 1.5 multiplier to make trend visible
      lastSmoothed = projectedCost;
      currentTrendX++;

      const forecastDate = new Date(year, month, day);
      forecastPoints.push({
        date: forecastDate.toISOString().split('T')[0],
        forecasted_cost: parseFloat(projectedCost.toFixed(2))
      });
      projectedTotal += projectedCost;
    }

    return { forecast: forecastPoints, projectedTotal };
  }
}
