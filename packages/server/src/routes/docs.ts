import { Router } from 'express';

export const docsRouter = Router();

const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'CostWatcher API',
    version: '1.0.0',
    description:
      'Self-hosted, multi-tenant LLM cost proxy, attribution, budgeting, anomaly detection, and FinOps API.',
  },
  servers: [{ url: '/', description: 'Current instance' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      proxyKeyAuth: { type: 'apiKey', in: 'header', name: 'X-CostWatcher-Key' },
    },
  },
  paths: {
    '/health': { get: { tags: ['System'], summary: 'Liveness probe', responses: { '200': { description: 'OK' } } } },
    '/ready': { get: { tags: ['System'], summary: 'Readiness probe (Postgres + Redis)', responses: { '200': { description: 'Ready' }, '503': { description: 'Degraded' } } } },
    '/metrics': { get: { tags: ['System'], summary: 'Prometheus metrics exposition (optional METRICS_TOKEN bearer auth)', responses: { '200': { description: 'text/plain Prometheus format' }, '401': { description: 'Unauthorized' } } } },
    '/api/v1/auth/config': { get: { tags: ['Auth'], summary: 'Public auth/deployment configuration (deploymentMode, signupAllowed, needsInitialSetup, ssoProviders)', responses: { '200': { description: 'Config' } } } },
    '/api/v1/auth/oidc/login': { get: { tags: ['Auth'], summary: 'Initiate OIDC / SSO PKCE authorization redirect', responses: { '302': { description: 'Redirect to IdP' }, '404': { description: 'OIDC not configured' } } } },
    '/api/v1/org/system-status': { get: { tags: ['System'], security: [{ bearerAuth: [] }], summary: 'Admin diagnostics: Postgres/Redis latency, BullMQ queue stats, SMTP/OIDC status', responses: { '200': { description: 'System status' } } } },
    '/api/v1/auth/register': { post: { tags: ['Auth'], summary: 'Register new organization and org_owner account (governed by SIGNUP_MODE)', responses: { '201': { description: 'Session created' }, '403': { description: 'Public registration disabled' } } } },
    '/api/v1/auth/login': { post: { tags: ['Auth'], summary: 'Authenticate and receive access token + httpOnly refresh cookie', responses: { '200': { description: 'Authenticated' } } } },
    '/api/v1/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotate refresh cookie and issue new short-lived access token', responses: { '200': { description: 'Rotated' } } } },
    '/api/v1/auth/logout': { post: { tags: ['Auth'], summary: 'Revoke refresh session and clear cookie', responses: { '200': { description: 'Logged out' } } } },
    '/api/v1/auth/me': { get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Get live authenticated user profile and team memberships', responses: { '200': { description: 'User profile' } } } },
    '/api/v1/auth/change-password': { post: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Change password and revoke other sessions', responses: { '200': { description: 'Updated' } } } },
    '/api/v1/auth/forgot-password': { post: { tags: ['Auth'], summary: 'Request password reset email link', responses: { '200': { description: 'Accepted' } } } },
    '/api/v1/auth/reset-password': { post: { tags: ['Auth'], summary: 'Complete password reset using reset token', responses: { '200': { description: 'Password reset' } } } },
    '/api/v1/auth/verify-email': { post: { tags: ['Auth'], summary: 'Verify account email address with emailed token', responses: { '200': { description: 'Verified' } } } },
    '/api/v1/auth/resend-verification': { post: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Resend email verification link', responses: { '200': { description: 'Sent' } } } },
    '/api/v1/org/onboarding-status': { get: { tags: ['Org'], security: [{ bearerAuth: [] }], summary: '3-step guided onboarding progress for current organization', responses: { '200': { description: 'Onboarding progress' } } } },
    '/api/v1/org/export': { get: { tags: ['Org'], security: [{ bearerAuth: [] }], summary: 'Download JSON archive of organization metadata and cost rollups (org_owner)', responses: { '200': { description: 'JSON export' } } } },
    '/api/v1/org': { delete: { tags: ['Org'], security: [{ bearerAuth: [] }], summary: 'Permanently delete organization with password + slug confirmation (org_owner)', responses: { '200': { description: 'Deleted' } } } },
    '/api/v1/billing/status': { get: { tags: ['Billing'], security: [{ bearerAuth: [] }], summary: 'Current organization plan tier, usage vs quotas, and available plans', responses: { '200': { description: 'Billing status' } } } },
    '/api/v1/billing/checkout': { post: { tags: ['Billing'], security: [{ bearerAuth: [] }], summary: 'Create Stripe Checkout session for Pro/Enterprise upgrade (cloud mode)', responses: { '200': { description: 'Checkout URL' } } } },
    '/api/v1/billing/portal': { post: { tags: ['Billing'], security: [{ bearerAuth: [] }], summary: 'Create Stripe Customer Portal session (cloud mode)', responses: { '200': { description: 'Portal URL' } } } },
    '/api/v1/billing/webhook': { post: { tags: ['Billing'], summary: 'Signed Stripe webhook receiver (checkout, subscription lifecycle, failed invoices)', responses: { '200': { description: 'Acknowledged' } } } },
    '/api/v1/admin/overview': { get: { tags: ['Platform Admin'], security: [{ bearerAuth: [] }], summary: 'Platform-wide tenant metrics and BullMQ queue health (SUPER_ADMIN_EMAILS)', responses: { '200': { description: 'Overview' } } } },
    '/api/v1/admin/orgs/{orgId}/plan': { patch: { tags: ['Platform Admin'], security: [{ bearerAuth: [] }], summary: 'Manually override tenant plan tier and quotas (SUPER_ADMIN_EMAILS)', responses: { '200': { description: 'Updated subscription' } } } },
    '/proxy/{provider}/{path}': {
      post: {
        tags: ['Proxy'],
        security: [{ proxyKeyAuth: [] }],
        summary: 'Forward LLM API request to openai, anthropic, gemini, groq, openrouter, together, deepseek, or custom',
        parameters: [
          { name: 'provider', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'path', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: { '200': { description: 'Upstream response (JSON, SSE stream, or binary)' }, '401': { description: 'Invalid/expired key' }, '403': { description: 'Model disallowed' }, '429': { description: 'Budget exhausted or RPM limit exceeded' }, '504': { description: 'Upstream timeout' } },
      },
    },
    '/api/v1/dashboard/cost-over-time': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Daily cost & cache hits time series (?range=this_month|last_month|last_3_months|all_time&team_id=...)', responses: { '200': { description: 'Time series' } } } },
    '/api/v1/dashboard/cost-breakdown': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Cost breakdown (?dimension=team|provider|model|project)', responses: { '200': { description: 'Breakdown items' } } } },
    '/api/v1/dashboard/usage-events': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Paginated request log with token, cached token, latency, and cost details', responses: { '200': { description: 'Events list' } } } },
    '/api/v1/dashboard/stream': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Real-time SSE stream of incoming proxied requests', responses: { '200': { description: 'text/event-stream' } } } },
    '/api/v1/dashboard/budget-status': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Current month team budget utilization & forecast', responses: { '200': { description: 'Budgets' } } } },
    '/api/v1/dashboard/forecast': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Month-end spend projection (MTD + remaining forecast)', responses: { '200': { description: 'Forecast' } } } },
    '/api/v1/dashboard/export/csv': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Download CSV cost report', responses: { '200': { description: 'CSV file' } } } },
    '/api/v1/dashboard/export/pdf': { get: { tags: ['Dashboard'], security: [{ bearerAuth: [] }], summary: 'Download monthly executive PDF report', responses: { '200': { description: 'PDF file' } } } },
    '/api/v1/teams': {
      get: { tags: ['Teams'], security: [{ bearerAuth: [] }], summary: 'List accessible teams', responses: { '200': { description: 'Teams list' } } },
      post: { tags: ['Teams'], security: [{ bearerAuth: [] }], summary: 'Create team (org_owner/org_admin)', responses: { '200': { description: 'Created team' } } },
    },
    '/api/v1/teams/{id}/projects': {
      get: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'List projects in team', responses: { '200': { description: 'Projects list' } } },
      post: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Create project in team', responses: { '201': { description: 'Created project' } } },
    },
    '/api/v1/teams/{id}/keys': {
      get: { tags: ['API Keys'], security: [{ bearerAuth: [] }], summary: 'List active proxy API keys for team', responses: { '200': { description: 'API keys' } } },
      post: { tags: ['API Keys'], security: [{ bearerAuth: [] }], summary: 'Generate scoped proxy key with optional project, allowed_models, rate_limit_rpm, expires_at', responses: { '200': { description: 'Key created (rawKey returned once)' } } },
    },
    '/api/v1/budgets': {
      get: { tags: ['Budgets'], security: [{ bearerAuth: [] }], summary: 'List monthly budgets with current spend and recurring rollover', responses: { '200': { description: 'Budgets' } } },
      post: { tags: ['Budgets'], security: [{ bearerAuth: [] }], summary: 'Upsert team monthly budget (alert/block enforcement + recurring)', responses: { '200': { description: 'Saved budget' } } },
    },
    '/api/v1/pricing-rules': {
      get: { tags: ['Pricing'], security: [{ bearerAuth: [] }], summary: 'List active model pricing rules (input, cached input, output)', responses: { '200': { description: 'Pricing catalog' } } },
      post: { tags: ['Pricing'], security: [{ bearerAuth: [] }], summary: 'Add or override model pricing rule (org_owner/org_admin)', responses: { '201': { description: 'Rule created' } } },
    },
    '/api/v1/providers': {
      get: { tags: ['Providers'], security: [{ bearerAuth: [] }], summary: 'List connected AI provider integrations (metadata only)', responses: { '200': { description: 'Providers' } } },
      post: { tags: ['Providers'], security: [{ bearerAuth: [] }], summary: 'Connect/update provider API key and optional custom_base_url', responses: { '200': { description: 'Connected' } } },
    },
    '/api/v1/policies': {
      get: { tags: ['Policies'], security: [{ bearerAuth: [] }], summary: 'List alerting policies', responses: { '200': { description: 'Policies' } } },
      post: { tags: ['Policies'], security: [{ bearerAuth: [] }], summary: 'Create alerting policy', responses: { '200': { description: 'Created' } } },
    },
    '/api/v1/policies/channels/{id}/test': {
      post: { tags: ['Policies'], security: [{ bearerAuth: [] }], summary: 'Send test alert to Slack, HMAC-signed Webhook, or Email channel', responses: { '200': { description: 'Delivered' } } },
    },
    '/api/v1/alerts': { get: { tags: ['Alerts'], security: [{ bearerAuth: [] }], summary: 'List org/team alerts', responses: { '200': { description: 'Alerts' } } } },
    '/api/v1/alerts/{id}/acknowledge': { post: { tags: ['Alerts'], security: [{ bearerAuth: [] }], summary: 'Acknowledge open alert', responses: { '200': { description: 'Acknowledged' } } } },
    '/api/v1/alerts/{id}/resolve': { post: { tags: ['Alerts'], security: [{ bearerAuth: [] }], summary: 'Resolve alert', responses: { '200': { description: 'Resolved' } } } },
    '/api/v1/org/settings': { get: { tags: ['Org'], security: [{ bearerAuth: [] }], summary: 'Get organization profile & users', responses: { '200': { description: 'Org settings' } } } },
    '/api/v1/org/users/{id}': { delete: { tags: ['Org'], security: [{ bearerAuth: [] }], summary: 'Remove user from organization (org_owner/org_admin)', responses: { '200': { description: 'Removed' } } } },
    '/api/v1/org/audit-logs': { get: { tags: ['Org'], security: [{ bearerAuth: [] }], summary: 'List recent organization audit logs', responses: { '200': { description: 'Audit logs' } } } },
  },
};

docsRouter.get('/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});

docsRouter.get('/', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CostWatcher API Reference</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { max-width: 960px; margin: 0 auto; padding: 32px 20px; line-height: 1.5; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #8884; padding-bottom: 16px; margin-bottom: 24px; }
    .endpoint { border: 1px solid #8884; border-radius: 8px; padding: 12px 16px; margin-bottom: 10px; display: flex; gap: 12px; align-items: baseline; }
    .method { font-family: monospace; font-weight: 700; font-size: 12px; padding: 2px 8px; border-radius: 4px; text-transform: uppercase; min-width: 58px; text-align: center; }
    .GET { background: #10b98122; color: #059669; }
    .POST { background: #3b82f622; color: #2563eb; }
    .PUT { background: #f59e0b22; color: #d97706; }
    .DELETE { background: #ef444422; color: #dc2626; }
    .path { font-family: monospace; font-weight: 600; }
    .desc { opacity: 0.8; font-size: 14px; }
    h2 { margin-top: 28px; font-size: 16px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.7; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1 style="margin:0;">CostWatcher API Documentation</h1>
      <p style="margin:6px 0 0;opacity:0.75;">OpenAPI 3.0.3 Reference</p>
    </div>
    <a href="/api/docs/openapi.json">Download openapi.json</a>
  </header>
  <div id="root">Loading OpenAPI specification...</div>
  <script>
    fetch('/api/docs/openapi.json')
      .then(r => r.json())
      .then(spec => {
        const grouped = {};
        for (const [path, methods] of Object.entries(spec.paths)) {
          for (const [method, info] of Object.entries(methods)) {
            const tag = (info.tags && info.tags[0]) || 'General';
            grouped[tag] = grouped[tag] || [];
            grouped[tag].push({ method: method.toUpperCase(), path, summary: info.summary || '' });
          }
        }
        const root = document.getElementById('root');
        root.innerHTML = '';
        for (const [tag, items] of Object.entries(grouped)) {
          const h2 = document.createElement('h2');
          h2.textContent = tag;
          root.appendChild(h2);
          for (const item of items) {
            const row = document.createElement('div');
            row.className = 'endpoint';
            row.innerHTML = '<span class="method ' + item.method + '">' + item.method + '</span>' +
              '<div><div class="path">' + item.path + '</div><div class="desc">' + item.summary + '</div></div>';
            root.appendChild(row);
          }
        }
      });
  </script>
</body>
</html>`);
});
