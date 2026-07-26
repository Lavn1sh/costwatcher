import { db } from './src/db/client';

async function run() {
  const orgRes = await db.query("SELECT id FROM organizations WHERE name = 'Acme Corp'");
  if (orgRes.rows.length === 0) {
    console.log('Acme Corp not found!');
    process.exit(1);
  }
  const orgId = orgRes.rows[0].id;
  console.log('Acme Corp Org ID:', orgId);

  const costs = await db.query("SELECT * FROM daily_team_cost WHERE org_id = $1", [orgId]);
  console.log('Costs rows count:', costs.rows.length);

  const teamRes = await db.query("SELECT * FROM teams WHERE org_id = $1", [orgId]);
  console.log('Teams for org:', teamRes.rows.map(r => r.name));

  const authUserRes = await db.query("SELECT id, org_id FROM users WHERE email = 'demo@acme.com'");
  console.log('User org_id:', authUserRes.rows[0]?.org_id);
  
  process.exit(0);
}
run();
