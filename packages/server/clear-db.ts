import { db } from './src/db/client';
async function run() {
  try {
    await db.query(`
      TRUNCATE organizations, users, teams, team_members, projects, api_keys, providers, pricing_rules, usage_events, cost_records, daily_team_cost, budgets, alerts CASCADE;
    `);
    console.log('Truncated all tables.');
  } catch(e) {
    console.error(e);
  }
  process.exit(0);
}
run();
