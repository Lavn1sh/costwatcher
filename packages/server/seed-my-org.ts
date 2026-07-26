import { db } from './src/db/client';

async function seedMyOrg() {
  const email = process.argv[2];
  if (!email) {
    console.error('Usage: npx tsx seed-my-org.ts <your-email>');
    process.exit(1);
  }

  console.log(`--- Starting Data Generation for ${email} ---`);

  // 1. Find User & Org
  const userRes = await db.query("SELECT id, org_id FROM users WHERE email = $1", [email]);
  if (!userRes.rows.length) {
    console.error(`User with email ${email} not found.`);
    process.exit(1);
  }
  const orgId = userRes.rows[0].org_id;

  // 2. Fetch or Create Teams
  const teams = ['Engineering', 'Product', 'Marketing'];
  const teamIds: Record<string, string> = {};
  
  for (const tName of teams) {
    let res = await db.query("SELECT id FROM teams WHERE name = $1 AND org_id = $2", [tName, orgId]);
    if (!res.rows.length) {
      res = await db.query("INSERT INTO teams (org_id, name, slug) VALUES ($1, $2, $3) RETURNING id", [orgId, tName, tName.toLowerCase()]);
    }
    teamIds[tName] = res.rows[0].id;
  }

  // 3. Ensure Providers
  const providers = ['openai', 'anthropic'];
  const providerIds: Record<string, string> = {};
  for (const p of providers) {
    let res = await db.query("SELECT id FROM providers WHERE name = $1", [p]);
    if (!res.rows.length) {
      res = await db.query("INSERT INTO providers (name) VALUES ($1) RETURNING id", [p]);
    }
    providerIds[p] = res.rows[0].id;
  }

  // Clear existing
  await db.query("DELETE FROM daily_team_cost WHERE org_id = $1", [orgId]);
  await db.query("DELETE FROM daily_user_cost WHERE org_id = $1", [orgId]);

  // Generate 30 days of baseline data
  console.log('Generating 30 days of baseline data...');
  const now = new Date();
  
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().split('T')[0];

    const dailyProfiles = [
      { team: 'Engineering', provider: 'openai', cost: 150 + Math.random() * 50 },
      { team: 'Engineering', provider: 'anthropic', cost: 80 + Math.random() * 20 },
      { team: 'Product', provider: 'openai', cost: 80 + Math.random() * 20 },
      { team: 'Marketing', provider: 'openai', cost: 20 + Math.random() * 5 }
    ];

    for (const p of dailyProfiles) {
      const selectedModel = p.provider === 'anthropic' ? 'claude-3-opus' : (Math.random() > 0.5 ? 'gpt-4' : 'gpt-3.5-turbo');
      await db.query(`
        INSERT INTO daily_team_cost (org_id, team_id, provider_id, model, date, total_cost, total_input_units, total_output_units, request_count)
        VALUES ($1, $2, $3, $4, $5, $6, 1000, 500, 50)
        ON CONFLICT (team_id, provider_id, model, date) DO UPDATE SET total_cost = $6
      `, [orgId, teamIds[p.team], providerIds[p.provider], selectedModel, dateStr, p.cost]);
      
      // Add User cost to Engineering
      if (p.team === 'Engineering') {
        await db.query(`
          INSERT INTO daily_user_cost (org_id, team_id, end_user_id, date, total_cost, total_input_units, total_output_units, request_count)
          VALUES ($1, $2, 'user_prod_1', $3, $4, 500, 250, 25)
          ON CONFLICT (team_id, end_user_id, date) DO UPDATE SET total_cost = daily_user_cost.total_cost + EXCLUDED.total_cost
        `, [orgId, teamIds['Engineering'], dateStr, p.cost * 0.6]);

        await db.query(`
          INSERT INTO daily_user_cost (org_id, team_id, end_user_id, date, total_cost, total_input_units, total_output_units, request_count)
          VALUES ($1, $2, 'user_prod_2', $3, $4, 500, 250, 25)
          ON CONFLICT (team_id, end_user_id, date) DO UPDATE SET total_cost = daily_user_cost.total_cost + EXCLUDED.total_cost
        `, [orgId, teamIds['Engineering'], dateStr, p.cost * 0.4]);
      }
    }
  }

  console.log('--- Success! Refresh your dashboard! ---');
  process.exit(0);
}

seedMyOrg().catch(console.error);
