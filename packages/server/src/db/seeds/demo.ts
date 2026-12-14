import '../../config/env';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { db } from '../client';
import { triggerAnomalyDetector } from '../../jobs/anomaly-detector';
import { triggerBudgetMonitor } from '../../jobs/budget-monitor';
import { triggerEfficiencyRecommender } from '../../jobs/efficiency-recommender';

const DEMO_PASSWORD = 'password123';

interface DemoUserSpec {
  name: string;
  email: string;
  orgRole: 'org_owner' | 'org_admin' | 'team_lead' | 'team_member';
  memberships: { teamSlug: string; teamRole: 'lead' | 'member' }[];
}

const DEMO_TEAMS = [
  {
    name: 'Engineering',
    slug: 'engineering',
    cacheEnabled: true,
    cacheTtl: 3600,
    budget: 4500,
    thresholdPct: 80,
    enforcementMode: 'alert' as const,
    projects: [
      { name: 'AI Copilot', slug: 'ai-copilot' },
      { name: 'Code Reviewer', slug: 'code-reviewer' },
    ],
    rawKey: 'cw_demo_eng_key_0000000000000001',
    keyLabel: 'Engineering Production Key',
  },
  {
    name: 'Product',
    slug: 'product',
    cacheEnabled: true,
    cacheTtl: 1800,
    budget: 2000,
    thresholdPct: 80,
    enforcementMode: 'alert' as const,
    projects: [{ name: 'Support Assistant', slug: 'support-assistant' }],
    rawKey: 'cw_demo_prod_key_000000000000002',
    keyLabel: 'Product Support Bot Key',
  },
  {
    name: 'Marketing',
    slug: 'marketing',
    cacheEnabled: false,
    cacheTtl: 3600,
    budget: 600,
    thresholdPct: 80,
    enforcementMode: 'block' as const,
    projects: [{ name: 'Campaign Copywriter', slug: 'campaign-copywriter' }],
    rawKey: 'cw_demo_mkt_key_0000000000000003',
    keyLabel: 'Marketing Content Studio Key',
  },
  {
    name: 'Data Science',
    slug: 'data-science',
    cacheEnabled: true,
    cacheTtl: 7200,
    budget: 3500,
    thresholdPct: 75,
    enforcementMode: 'alert' as const,
    projects: [{ name: 'Eval Pipeline', slug: 'eval-pipeline' }],
    rawKey: 'cw_demo_ds_key_00000000000000004',
    keyLabel: 'Data Science Batch Eval Key',
  },
];

const DEMO_USERS: DemoUserSpec[] = [
  {
    name: 'Priya Sharma',
    email: 'owner@acme.com',
    orgRole: 'org_owner',
    memberships: [
      { teamSlug: 'engineering', teamRole: 'lead' },
      { teamSlug: 'product', teamRole: 'member' },
      { teamSlug: 'marketing', teamRole: 'member' },
      { teamSlug: 'data-science', teamRole: 'member' },
    ],
  },
  {
    name: 'Marcus Vance',
    email: 'admin@acme.com',
    orgRole: 'org_admin',
    memberships: [
      { teamSlug: 'product', teamRole: 'lead' },
      { teamSlug: 'engineering', teamRole: 'member' },
    ],
  },
  {
    name: 'Elena Rostova',
    email: 'eng.lead@acme.com',
    orgRole: 'team_lead',
    memberships: [
      { teamSlug: 'engineering', teamRole: 'lead' },
      { teamSlug: 'data-science', teamRole: 'member' },
    ],
  },
  {
    name: 'David Chen',
    email: 'product.lead@acme.com',
    orgRole: 'team_lead',
    memberships: [
      { teamSlug: 'product', teamRole: 'lead' },
      { teamSlug: 'marketing', teamRole: 'member' },
    ],
  },
  {
    name: 'Aisha Patel',
    email: 'ds.lead@acme.com',
    orgRole: 'team_lead',
    memberships: [{ teamSlug: 'data-science', teamRole: 'lead' }],
  },
  {
    name: 'Alice Nguyen',
    email: 'alice@acme.com',
    orgRole: 'team_member',
    memberships: [
      { teamSlug: 'engineering', teamRole: 'member' },
      { teamSlug: 'product', teamRole: 'member' },
    ],
  },
  {
    name: 'Bob Martinez',
    email: 'bob@acme.com',
    orgRole: 'team_member',
    memberships: [{ teamSlug: 'engineering', teamRole: 'member' }],
  },
  {
    name: 'Claire Dubois',
    email: 'claire@acme.com',
    orgRole: 'team_member',
    memberships: [{ teamSlug: 'marketing', teamRole: 'member' }],
  },
];

async function seedDemo() {
  console.log('--- Starting Full Multi-Role Acme Corp Demo Seed ---');

  // 1. Organization
  const orgRes = await db.query(
    `INSERT INTO organizations (name, slug)
     VALUES ('Acme Corp', 'acme-corp')
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`
  );
  const orgId = orgRes.rows[0].id;

  // 2. Teams, Projects, Budgets, and Scoped Proxy API Keys
  const teamIds: Record<string, string> = {};
  const projectIds: Record<string, string> = {};
  const apiKeyIds: Record<string, string> = {};

  for (const t of DEMO_TEAMS) {
    const teamRes = await db.query(
      `INSERT INTO teams (org_id, name, slug, cache_enabled, cache_ttl_seconds)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, slug) DO UPDATE SET
         name = EXCLUDED.name,
         cache_enabled = EXCLUDED.cache_enabled,
         cache_ttl_seconds = EXCLUDED.cache_ttl_seconds
       RETURNING id`,
      [orgId, t.name, t.slug, t.cacheEnabled, t.cacheTtl]
    );
    const teamId = teamRes.rows[0].id;
    teamIds[t.slug] = teamId;

    for (const proj of t.projects) {
      const projRes = await db.query(
        `INSERT INTO projects (team_id, name, slug)
         VALUES ($1, $2, $3)
         ON CONFLICT (team_id, slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [teamId, proj.name, proj.slug]
      );
      projectIds[proj.slug] = projRes.rows[0].id;
    }

    await db.query(
      `INSERT INTO budgets (team_id, month, amount, alert_threshold_pct, enforcement_mode)
       VALUES ($1, date_trunc('month', now())::date, $2, $3, $4)
       ON CONFLICT (team_id, month) DO UPDATE SET
         amount = EXCLUDED.amount,
         alert_threshold_pct = EXCLUDED.alert_threshold_pct,
         enforcement_mode = EXCLUDED.enforcement_mode`,
      [teamId, t.budget, t.thresholdPct, t.enforcementMode]
    );

    const keyHash = crypto.createHash('sha256').update(t.rawKey).digest('hex');
    const keyRes = await db.query(
      `INSERT INTO api_keys (team_id, project_id, key_hash, key_prefix, label, last_used_at)
       VALUES ($1, $2, $3, $4, $5, now() - interval '5 minutes')
       ON CONFLICT (key_hash) DO UPDATE SET
         is_active = true,
         last_used_at = now() - interval '5 minutes'
       RETURNING id`,
      [teamId, projectIds[t.projects[0].slug], keyHash, t.rawKey.slice(0, 7), t.keyLabel]
    );
    apiKeyIds[t.slug] = keyRes.rows[0].id;
  }

  // 3. Users & Cross-Team Role Assignments
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userIds: Record<string, string> = {};

  for (const u of DEMO_USERS) {
    const userRes = await db.query(
      `INSERT INTO users (org_id, email, password_hash, role, name)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE SET
         org_id = EXCLUDED.org_id,
         password_hash = EXCLUDED.password_hash,
         role = EXCLUDED.role,
         name = EXCLUDED.name
       RETURNING id`,
      [orgId, u.email, passwordHash, u.orgRole, u.name]
    );
    const userId = userRes.rows[0].id;
    userIds[u.email] = userId;

    // Reset team memberships for clean deterministic demo state
    await db.query('DELETE FROM team_members WHERE user_id = $1', [userId]);
    for (const m of u.memberships) {
      await db.query(
        `INSERT INTO team_members (team_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [teamIds[m.teamSlug], userId, m.teamRole]
      );
    }
  }

  // 4. Providers & Pricing Rules
  const providerDefs = [
    { name: 'openai', displayName: 'OpenAI', baseUrl: 'https://api.openai.com' },
    { name: 'anthropic', displayName: 'Anthropic', baseUrl: 'https://api.anthropic.com' },
    { name: 'gemini', displayName: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com' },
    { name: 'groq', displayName: 'Groq', baseUrl: 'https://api.groq.com' },
  ];
  const providerIds: Record<string, string> = {};
  for (const p of providerDefs) {
    const res = await db.query(
      `INSERT INTO providers (name, display_name, base_url)
       VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [p.name, p.displayName, p.baseUrl]
    );
    providerIds[p.name] = res.rows[0].id;
  }

  const requiredRules = [
    { provider: 'openai', model: 'gpt-4', inputPerM: 30.0, outputPerM: 60.0 },
    { provider: 'openai', model: 'gpt-4o', inputPerM: 2.5, outputPerM: 10.0 },
    { provider: 'openai', model: 'gpt-4o-mini', inputPerM: 0.15, outputPerM: 0.6 },
    { provider: 'anthropic', model: 'claude-3-5-sonnet', inputPerM: 3.0, outputPerM: 15.0 },
    { provider: 'gemini', model: 'gemini-2.5-flash', inputPerM: 0.15, outputPerM: 0.6 },
    { provider: 'groq', model: 'llama-3.3-70b-versatile', inputPerM: 0.59, outputPerM: 0.79 },
  ];

  const pricingRuleIds: Record<string, string> = {};
  for (const r of requiredRules) {
    let res = await db.query(
      `SELECT id FROM pricing_rules WHERE provider_id = $1 AND model = $2 AND effective_to IS NULL LIMIT 1`,
      [providerIds[r.provider], r.model]
    );
    if (res.rows.length === 0) {
      res = await db.query(
        `INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from)
         VALUES ($1, $2, 'token', $3, $4, '2024-01-01')
         RETURNING id`,
        [providerIds[r.provider], r.model, (r.inputPerM / 1_000_000).toFixed(12), (r.outputPerM / 1_000_000).toFixed(12)]
      );
    }
    pricingRuleIds[`${r.provider}:${r.model}`] = res.rows[0].id;
  }

  // Clear previous demo telemetry & alerts for Acme Corp so re-running is clean
  await db.query('DELETE FROM daily_team_cost WHERE org_id = $1', [orgId]);
  await db.query('DELETE FROM daily_tag_cost WHERE org_id = $1', [orgId]);
  await db.query('DELETE FROM usage_events WHERE org_id = $1', [orgId]);
  await db.query('DELETE FROM alerts WHERE org_id = $1', [orgId]);
  await db.query('DELETE FROM policies WHERE org_id = $1', [orgId]);
  await db.query('DELETE FROM notification_channels WHERE org_id = $1', [orgId]);

  // 5. Generate 30 days of multi-team, multi-provider cost & tag rollups
  console.log('Generating 30 days of multi-team usage, tag, and end-user rollups...');
  const now = new Date();

  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    const dateStr = d.toISOString().split('T')[0];

    const profiles = [
      {
        teamSlug: 'engineering',
        provider: 'openai',
        model: 'gpt-4',
        cost: 95 + Math.random() * 25,
        reqs: 80,
        cacheHits: 14,
        feature: 'code-reviewer',
        env: 'production',
        users: ['alice@acme.com', 'bob@acme.com', 'eng.lead@acme.com'],
      },
      {
        teamSlug: 'engineering',
        provider: 'anthropic',
        model: 'claude-3-5-sonnet',
        cost: 55 + Math.random() * 15,
        reqs: 95,
        cacheHits: 20,
        feature: 'ai-copilot',
        env: 'production',
        users: ['alice@acme.com', 'bob@acme.com'],
      },
      {
        teamSlug: 'product',
        provider: 'openai',
        model: 'gpt-4o',
        cost: 42 + Math.random() * 12,
        reqs: 110,
        cacheHits: 32,
        feature: 'support-assistant',
        env: 'production',
        users: ['product.lead@acme.com', 'alice@acme.com'],
      },
      {
        teamSlug: 'marketing',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        cost: 36 + Math.random() * 8,
        reqs: 140,
        cacheHits: 0,
        feature: 'campaign-copywriter',
        env: 'production',
        users: ['claire@acme.com', 'product.lead@acme.com'],
      },
      {
        teamSlug: 'data-science',
        provider: 'groq',
        model: 'llama-3.3-70b-versatile',
        cost: 68 + Math.random() * 18,
        reqs: 260,
        cacheHits: 45,
        feature: 'eval-pipeline',
        env: 'staging',
        users: ['ds.lead@acme.com', 'eng.lead@acme.com'],
      },
    ];

    // Visible spend spike 2 days ago for Engineering
    if (i === 2) {
      profiles[0].cost = 740.25;
      console.log('>>> Injected historical spend spike for Engineering on', dateStr);
    }

    for (const p of profiles) {
      const teamId = teamIds[p.teamSlug];
      const providerId = providerIds[p.provider];
      await db.query(
        `INSERT INTO daily_team_cost (org_id, team_id, provider_id, model, date, total_cost, total_input_units, total_output_units, request_count, cache_hits)
         VALUES ($1, $2, $3, $4, $5, $6, 42000, 18000, $7, $8)
         ON CONFLICT (team_id, provider_id, model, date) DO UPDATE SET total_cost = EXCLUDED.total_cost`,
        [orgId, teamId, providerId, p.model, dateStr, p.cost.toFixed(6), p.reqs, p.cacheHits]
      );

      // Feature & environment tags
      await db.query(
        `INSERT INTO daily_tag_cost (org_id, team_id, provider_id, model, date, tag_key, tag_value, total_cost, total_input_units, total_output_units, request_count)
         VALUES
           ($1, $2, $3, $4, $5, 'env', $6, $8, 42000, 18000, $9),
           ($1, $2, $3, $4, $5, 'feature', $7, $8, 42000, 18000, $9)
         ON CONFLICT (team_id, provider_id, model, date, tag_key, tag_value) DO UPDATE SET total_cost = EXCLUDED.total_cost`,
        [orgId, teamId, providerId, p.model, dateStr, p.env, p.feature, p.cost.toFixed(6), p.reqs]
      );

      // Distribute spend across team users
      const share = p.cost / p.users.length;
      const userReqs = Math.max(1, Math.round(p.reqs / p.users.length));
      for (const userEmail of p.users) {
        await db.query(
          `INSERT INTO daily_tag_cost (org_id, team_id, provider_id, model, date, tag_key, tag_value, total_cost, total_input_units, total_output_units, request_count)
           VALUES ($1, $2, $3, $4, $5, 'user', $6, $7, 14000, 6000, $8)
           ON CONFLICT (team_id, provider_id, model, date, tag_key, tag_value)
           DO UPDATE SET total_cost = daily_tag_cost.total_cost + EXCLUDED.total_cost, request_count = daily_tag_cost.request_count + EXCLUDED.request_count`,
          [orgId, teamId, providerId, p.model, dateStr, userEmail, share.toFixed(6), userReqs]
        );
      }
    }
  }

  // 6. Seed recent usage_events + cost_records across all 4 teams (for Recent Requests table & live anomaly trigger)
  const sampleRequests = [
    { teamSlug: 'engineering', provider: 'anthropic', model: 'claude-3-5-sonnet', endpoint: '/anthropic/v1/messages', inTok: 3200, outTok: 1100, status: 200, latency: 840, user: 'alice@acme.com', cost: 0.0261, minsAgo: 4 },
    { teamSlug: 'product', provider: 'openai', model: 'gpt-4o', endpoint: '/openai/v1/chat/completions', inTok: 1850, outTok: 620, status: 200, latency: 530, user: 'product.lead@acme.com', cost: 0.0108, minsAgo: 7 },
    { teamSlug: 'marketing', provider: 'gemini', model: 'gemini-2.5-flash', endpoint: '/gemini/v1beta/models/gemini-2.5-flash:generateContent', inTok: 4500, outTok: 1900, status: 200, latency: 390, user: 'claire@acme.com', cost: 0.0018, minsAgo: 11 },
    { teamSlug: 'data-science', provider: 'groq', model: 'llama-3.3-70b-versatile', endpoint: '/groq/openai/v1/chat/completions', inTok: 9800, outTok: 2400, status: 200, latency: 215, user: 'ds.lead@acme.com', cost: 0.0077, minsAgo: 14 },
    { teamSlug: 'marketing', provider: 'openai', model: 'gpt-4o-mini', endpoint: '/openai/v1/chat/completions', inTok: 900, outTok: 0, status: 429, latency: 48, user: 'claire@acme.com', cost: 0, minsAgo: 19 },
  ];

  for (const req of sampleRequests) {
    const ueId = (
      await db.query(
        `INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms, end_user_id, tags, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now() - ($13 || ' minutes')::interval)
         RETURNING id`,
        [
          orgId,
          teamIds[req.teamSlug],
          apiKeyIds[req.teamSlug],
          providerIds[req.provider],
          req.model,
          req.endpoint,
          req.inTok,
          req.outTok,
          req.status,
          req.latency,
          req.user,
          JSON.stringify({ env: req.teamSlug === 'data-science' ? 'staging' : 'production' }),
          String(req.minsAgo),
        ]
      )
    ).rows[0].id;

    const ruleId = pricingRuleIds[`${req.provider}:${req.model}`];
    if (ruleId && req.cost > 0) {
      await db.query(
        `INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost, created_at)
         VALUES ($1, $2, $3, $4, $5, now() - ($6 || ' minutes')::interval)`,
        [ueId, ruleId, (req.cost * 0.4).toFixed(6), (req.cost * 0.6).toFixed(6), req.cost.toFixed(6), String(req.minsAgo)]
      );
    }
  }

  // 7 baseline 15-minute buckets + 1 live anomaly spike for Engineering / OpenAI
  const gpt4RuleId = pricingRuleIds['openai:gpt-4'];
  for (let i = 1; i <= 7; i++) {
    const ueId = (
      await db.query(
        `INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms, end_user_id, tags, created_at)
         VALUES ($1, $2, $3, $4, 'gpt-4', '/openai/v1/chat/completions', 4000, 2000, 200, 610, 'alice@acme.com', '{"env":"production","feature":"code-reviewer"}', now() - interval '${i * 15} minutes')
         RETURNING id`,
        [orgId, teamIds['engineering'], apiKeyIds['engineering'], providerIds['openai']]
      )
    ).rows[0].id;
    await db.query(
      `INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost, created_at)
       VALUES ($1, $2, 0.12, 0.12, 0.24, now() - interval '${i * 15} minutes')`,
      [ueId, gpt4RuleId]
    );
  }

  const spikeEventId = (
    await db.query(
      `INSERT INTO usage_events (org_id, team_id, api_key_id, provider_id, model, endpoint, input_units, output_units, status_code, latency_ms, end_user_id, tags)
       VALUES ($1, $2, $3, $4, 'gpt-4', '/openai/v1/chat/completions', 250000, 125000, 200, 2140, 'bob@acme.com', '{"env":"production","feature":"batch-summarizer"}')
       RETURNING id`,
      [orgId, teamIds['engineering'], apiKeyIds['engineering'], providerIds['openai']]
    )
  ).rows[0].id;
  await db.query(
    `INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost)
     VALUES ($1, $2, 7.50, 7.50, 15.00)`,
    [spikeEventId, gpt4RuleId]
  );

  // 7. Sample Notification Channels, Policies & Audit Logs
  const engChannelRes = await db.query(
    `INSERT INTO notification_channels (org_id, team_id, name, type, config)
     VALUES ($1, $2, '#eng-ai-alerts', 'slack', '{"url":"https://hooks.slack.com/services/DEMO/ENG/ALERTS"}')
     RETURNING id`,
    [orgId, teamIds['engineering']]
  );
  const orgChannelRes = await db.query(
    `INSERT INTO notification_channels (org_id, team_id, name, type, config)
     VALUES ($1, NULL, 'FinOps Digest', 'email', '{"email":"finops@acme.com"}')
     RETURNING id`,
    [orgId]
  );

  const engPolicyRes = await db.query(
    `INSERT INTO policies (org_id, team_id, name, condition_type, condition_value, severity)
     VALUES ($1, $2, 'Engineering Daily Spend Guardrail', 'daily_spend_exceeds', '{"amount": 250}', 'critical')
     RETURNING id`,
    [orgId, teamIds['engineering']]
  );
  const orgPolicyRes = await db.query(
    `INSERT INTO policies (org_id, team_id, name, condition_type, condition_value, severity)
     VALUES ($1, NULL, 'Org-Wide Daily Spend Threshold', 'daily_spend_exceeds', '{"amount": 500}', 'warning')
     RETURNING id`,
    [orgId]
  );
  await db.query(
    `INSERT INTO policy_channels (policy_id, channel_id) VALUES ($1, $2), ($3, $4)`,
    [engPolicyRes.rows[0].id, engChannelRes.rows[0].id, orgPolicyRes.rows[0].id, orgChannelRes.rows[0].id]
  );

  await db.query(
    `INSERT INTO audit_logs (org_id, actor_id, action, target_type, target_id, metadata)
     VALUES
       ($1, $2, 'team_created', 'team', $4, '{"name":"Engineering","slug":"engineering"}'),
       ($1, $2, 'budget_upserted', 'budget', $4, '{"amount":4500,"enforcement_mode":"alert"}'),
       ($1, $3, 'budget_upserted', 'budget', $5, '{"amount":600,"enforcement_mode":"block"}')`,
    [orgId, userIds['owner@acme.com'], userIds['admin@acme.com'], teamIds['engineering'], teamIds['marketing']]
  );

  // 8. Trigger live background monitors to generate realistic alerts
  console.log('Running Anomaly Detector, Budget Monitor, and Efficiency Recommender...');
  await triggerAnomalyDetector();
  await triggerBudgetMonitor();
  await triggerEfficiencyRecommender();

  const alertsRes = await db.query('SELECT id, type, severity, title FROM alerts WHERE org_id = $1', [orgId]);

  console.log('\n====================================================================');
  console.log('  Acme Corp Demo Seed Complete!');
  console.log(`  Generated ${alertsRes.rows.length} active alert(s).`);
  console.log(`  Password for ALL demo accounts: ${DEMO_PASSWORD}`);
  console.log('====================================================================');
  console.log('\nDemo Accounts (RBAC & Multi-Team Isolation Matrix):');
  for (const u of DEMO_USERS) {
    const teamsSummary = u.memberships.map((m) => `${m.teamSlug}:${m.teamRole}`).join(', ');
    console.log(`  - ${u.email.padEnd(24)} | ${u.orgRole.padEnd(11)} | ${u.name.padEnd(15)} | Teams: ${teamsSummary}`);
  }
  console.log('\nTeam Proxy API Keys (X-CostWatcher-Key):');
  for (const t of DEMO_TEAMS) {
    console.log(`  - ${t.name.padEnd(14)} | ${t.rawKey} | Budget: $${t.budget} (${t.enforcementMode})`);
  }
  console.log('====================================================================\n');
}

seedDemo()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.close();
  });
