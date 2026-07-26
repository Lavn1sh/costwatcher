import { db } from './src/db/client';
import { triggerAnomalyDetector } from './src/jobs/anomaly-detector';
import { triggerBudgetMonitor } from './src/jobs/budget-monitor';
import { triggerEfficiencyRecommender } from './src/jobs/efficiency-recommender';

async function seedDemo() {
  console.log('--- Starting Demo Seed ---');

  // 1. Ensure Org
  let orgRes = await db.query("SELECT id FROM organizations WHERE name = 'Acme Corp'");
  if (!orgRes.rows.length) {
    orgRes = await db.query("INSERT INTO organizations (name, slug) VALUES ('Acme Corp', 'acme-corp') RETURNING id");
  }
  const orgId = orgRes.rows[0].id;

  // 2. Teams
  const teams = [
    { name: 'Engineering', slug: 'engineering' },
    { name: 'Product', slug: 'product' },
    { name: 'Marketing', slug: 'marketing' }
  ];
  
  const teamIds: Record<string, string> = {};
  for (const t of teams) {
    let res = await db.query("SELECT id FROM teams WHERE slug = $1 AND org_id = $2", [t.slug, orgId]);
    if (!res.rows.length) {
      res = await db.query("INSERT INTO teams (org_id, name, slug) VALUES ($1, $2, $3) RETURNING id", [orgId, t.name, t.slug]);
    }
    teamIds[t.name] = res.rows[0].id;
  }

  // 3. Providers
  const providers = ['openai', 'anthropic'];
  const providerIds: Record<string, string> = {};
  for (const p of providers) {
    let res = await db.query("SELECT id FROM providers WHERE name = $1", [p]);
    if (!res.rows.length) {
      res = await db.query("INSERT INTO providers (name) VALUES ($1) RETURNING id", [p]);
    }
    providerIds[p] = res.rows[0].id;
  }

  // 5. Pricing Rules
  const rules = [
    { provider: 'openai', model: 'gpt-4', input_price: 30.00, output_price: 60.00 },
    { provider: 'openai', model: 'gpt-3.5-turbo', input_price: 0.50, output_price: 1.50 },
    { provider: 'anthropic', model: 'claude-3-opus', input_price: 15.00, output_price: 75.00 }
  ];
  for (const r of rules) {
    await db.query(`
      INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from)
      VALUES ($1, $2, 'token', $3, $4, '2020-01-01')
      ON CONFLICT DO NOTHING
    `, [providerIds[r.provider], r.model, r.input_price / 1000000, r.output_price / 1000000]);
  }

  // Clear existing daily_team_cost to restart demo
  await db.query("DELETE FROM daily_team_cost WHERE org_id = $1", [orgId]);
  await db.query("DELETE FROM alerts WHERE org_id = $1", [orgId]);

  // 6. Generate Baseline Data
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

    // Inject SPIKE 2 days ago for Engineering / OpenAI
    if (i === 2) {
      dailyProfiles[0].cost = 3200.50; // Massive spike!
      console.log('>>> Injected cost anomaly for Engineering on', dateStr);
    }

    for (const p of dailyProfiles) {
      const selectedModel = p.provider === 'anthropic' ? 'claude-3-opus' : (Math.random() > 0.5 ? 'gpt-4' : 'gpt-3.5-turbo');
      await db.query(`
        INSERT INTO daily_team_cost (org_id, team_id, provider_id, model, date, total_cost, total_input_units, total_output_units, request_count)
        VALUES ($1, $2, $3, $4, $5, $6, 1000, 500, 50)
        ON CONFLICT (team_id, provider_id, model, date) DO UPDATE SET total_cost = $6
      `, [orgId, teamIds[p.team], providerIds[p.provider], selectedModel, dateStr, p.cost]);
    }
  }

  // Budgets
  for (const teamName of Object.keys(teamIds)) {
    const tId = teamIds[teamName];
    await db.query(`
      INSERT INTO budgets (team_id, month, amount, alert_threshold_pct)
      VALUES ($1, date_trunc('month', now())::date, 2500.00, 80)
      ON CONFLICT (team_id, month) DO UPDATE SET amount = 2500.00
    `, [tId]);
  }

  // To trigger an anomaly alert right now, we need a usage event in the current bucket
  console.log('Injecting anomalous usage event right now for realtime trigger...');
  const apiKeyRes = await db.query("INSERT INTO api_keys (team_id, key_hash, key_prefix, label) VALUES ($1, 'hash-demo', 'prefix', 'demo') ON CONFLICT DO NOTHING RETURNING id", [teamIds['Engineering']]);
  let apiKeyId = apiKeyRes.rows[0]?.id;
  if (!apiKeyId) {
    const r = await db.query("SELECT id FROM api_keys WHERE key_hash = 'hash-demo' LIMIT 1");
    apiKeyId = r.rows[0].id;
  }
  
  const pricingRuleRes = await db.query("INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from) VALUES ($1, 'gpt-4', 'token', 0.1, 0.1, '2020-01-01') ON CONFLICT DO NOTHING RETURNING id", [providerIds['openai']]);
  let pricingRuleId = pricingRuleRes.rows[0]?.id;
  if (!pricingRuleId) {
    const r = await db.query("SELECT id FROM pricing_rules WHERE provider_id = $1 LIMIT 1", [providerIds['openai']]);
    pricingRuleId = r.rows[0].id;
  }

  // Fake baseline for anomaly (7 buckets)
  for (let i = 1; i <= 7; i++) {
    const ueId = (await db.query(`
      INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms, created_at)
      VALUES ($1, $2, $3, $4, 'gpt-4', '/v1', 10, 10, 200, 100, now() - interval '${i * 15} minutes') RETURNING id
    `, [orgId, teamIds['Engineering'], apiKeyId, providerIds['openai']])).rows[0].id;
    await db.query(`INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost, created_at) VALUES ($1, $2, 0.25, 0.25, 0.50, now() - interval '${i * 15} minutes')`, [ueId, pricingRuleId]);
  }
  
  // Fake anomalous usage right now
  const ueId = (await db.query(`
    INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms)
    VALUES ($1, $2, $3, $4, 'gpt-4', '/v1', 100000, 50000, 200, 100) RETURNING id
  `, [orgId, teamIds['Engineering'], apiKeyId, providerIds['openai']])).rows[0].id;
  await db.query(`INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost) VALUES ($1, $2, 22.50, 22.50, 45.00)`, [ueId, pricingRuleId]);

  console.log('Triggering Anomaly Detector...');
  await triggerAnomalyDetector();

  console.log('Triggering Budget Monitor...');
  await triggerBudgetMonitor();

  console.log('Triggering Efficiency Recommender...');
  await triggerEfficiencyRecommender();

  const alerts = await db.query("SELECT * FROM alerts");
  console.log(`Created ${alerts.rows.length} alerts!`);

  console.log('--- Demo Seed Complete ---');
  process.exit(0);
}

seedDemo().catch(console.error);
