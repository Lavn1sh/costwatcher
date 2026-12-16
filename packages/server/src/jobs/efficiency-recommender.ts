import { db } from '../db/client';
import { AlertingService } from '../services/alerting.service';
import { withDistributedLock } from '../utils/distributedLock';

export function startEfficiencyRecommender() {
  console.log('Starting Efficiency Recommender job...');
  // Run every 24 hours with a distributed lock so multi-replica workers never duplicate recommendations
  const timer = setInterval(() => {
    withDistributedLock('cron:efficiency-recommender', 30 * 60 * 1000, triggerEfficiencyRecommender).catch((err) =>
      console.error('[Job:EfficiencyRecommender] Error:', err)
    );
  }, 24 * 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

export async function triggerEfficiencyRecommender() {
  const client = await db.getClient();
  try {
    const res = await client.query(`
      SELECT 
        org_id, team_id, model,
        SUM(total_input_units) as total_input,
        SUM(total_cost) as total_cost
      FROM daily_team_cost
      WHERE date >= (now() - interval '7 days')
      GROUP BY org_id, team_id, model
      HAVING SUM(total_input_units) > 1000
    `);

    for (const row of res.rows) {
      if (row.model === 'gpt-4') {
        const potentialSavings = (Number(row.total_cost) * 0.9).toFixed(2); // Estimate ~90% savings based on API pricing
        const msg = `Optimization opportunity: Your team used ${row.total_input} tokens on ${row.model} in the last 7 days. Switching to gpt-4o-mini could save you approximately $${potentialSavings}.`;

        // Check if an open recommendation already exists for this team/model this week to avoid spam
        const existing = await client.query(`
          SELECT id FROM alerts 
          WHERE team_id = $1 AND type = 'recommendation' AND status = 'open'
        `, [row.team_id]);

        if (!existing.rows.length) {
          await AlertingService.createAlert(
            row.org_id,
            row.team_id,
            'recommendation',
            'low',
            'Efficiency Recommendation',
            { message: msg }
          );
          console.log(`Generated efficiency recommendation for team ${row.team_id}`);
        }
      }
    }
  } catch (err) {
    console.error('Error in Efficiency Recommender:', err);
  } finally {
    client.release();
  }
}
