import { db } from './src/db/client';
import { triggerAnomalyDetector } from './src/jobs/anomaly-detector';
import { triggerBudgetMonitor } from './src/jobs/budget-monitor';

async function run() {
  console.log('Ensuring baseline data exists...');

  // 1. Ensure Org exists
  let orgRes = await db.query("SELECT id FROM organizations LIMIT 1");
  if (!orgRes.rows.length) {
    orgRes = await db.query("INSERT INTO organizations (name, slug) VALUES ('Test Org', 'test-org') RETURNING id");
  }
  const orgId = orgRes.rows[0].id;

  // 2. Ensure Team exists
  let teamRes = await db.query("SELECT id FROM teams LIMIT 1");
  if (!teamRes.rows.length) {
    teamRes = await db.query("INSERT INTO teams (org_id, name, slug) VALUES ($1, 'Test Team', 'test-team') RETURNING id", [orgId]);
  }
  const teamId = teamRes.rows[0].id;

  // 3. Ensure Provider exists
  let providerRes = await db.query("SELECT id FROM providers LIMIT 1");
  if (!providerRes.rows.length) {
    providerRes = await db.query("INSERT INTO providers (name, display_name, base_url) VALUES ('openai', 'OpenAI', 'http') RETURNING id");
  }
  const providerId = providerRes.rows[0].id;

  // 4. Ensure API Key exists
  let apiKeyRes = await db.query("SELECT id FROM api_keys LIMIT 1");
  if (!apiKeyRes.rows.length) {
    apiKeyRes = await db.query("INSERT INTO api_keys (team_id, key_hash, key_prefix, label) VALUES ($1, 'hash', 'prefix', 'label') RETURNING id", [teamId]);
  }
  const apiKeyId = apiKeyRes.rows[0].id;

  // 5. Ensure Pricing Rule exists
  let pricingRuleRes = await db.query("SELECT id FROM pricing_rules LIMIT 1");
  if (!pricingRuleRes.rows.length) {
    pricingRuleRes = await db.query("INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from) VALUES ($1, 'gpt-4', 'token', 0.1, 0.1, '2020-01-01') RETURNING id", [providerId]);
  }
  const pricingRuleId = pricingRuleRes.rows[0].id;

  // 6. Ensure Budget exists
  await db.query(`
    INSERT INTO budgets (team_id, month, amount, alert_threshold_pct)
    VALUES ($1, date_trunc('month', now())::date, 1000.00, 80)
    ON CONFLICT (team_id, month) DO NOTHING
  `, [teamId]);

  console.log('Injecting historical baseline data (7 buckets)...');
  for (let i = 1; i <= 7; i++) {
    const pastUeRes = await db.query(
      `INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms, created_at)
       VALUES ($1, $2, $3, $4, 'gpt-4', '/v1/chat/completions', 1000, 500, 200, 150, now() - interval '${i * 15} minutes')
       RETURNING id`,
      [orgId, teamId, apiKeyId, providerId]
    );
    const pastUeId = pastUeRes.rows[0].id;
    await db.query(
      `INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost, created_at)
       VALUES ($1, $2, 0.50, 0.50, 1.00, now() - interval '${i * 15} minutes')`,
      [pastUeId, pricingRuleId]
    );
  }

  console.log('Injecting anomalous usage event (current bucket)...');
  const ueRes = await db.query(
    `INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms)
     VALUES ($1, $2, $3, $4, 'gpt-4', '/v1/chat/completions', 1000000, 500000, 200, 1500)
     RETURNING id`,
    [orgId, teamId, apiKeyId, providerId]
  );
  const ueId = ueRes.rows[0].id;
  await db.query(
    `INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost)
     VALUES ($1, $2, 30.00, 30.00, 60.00)`,
    [ueId, pricingRuleId]
  );

  console.log('Updating daily cost to trigger budget alert...');
  await db.query(
    `INSERT INTO daily_team_cost (org_id, team_id, provider_id, model, date, total_cost, total_input_units, total_output_units, request_count)
     VALUES ($1, $2, $3, 'gpt-4', date_trunc('month', now())::date, 5000.00, 10000, 5000, 100)
     ON CONFLICT (team_id, provider_id, model, date)
     DO UPDATE SET total_cost = daily_team_cost.total_cost + 5000.00`,
    [orgId, teamId, providerId]
  );

  console.log('Running Anomaly Detector...');
  await triggerAnomalyDetector();

  console.log('Running Budget Monitor...');
  await triggerBudgetMonitor();

  const alerts = await db.query('SELECT * FROM alerts');
  console.log('Created Alerts in DB:', alerts.rows.map(r => r.title));

  console.log('Done!');
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
