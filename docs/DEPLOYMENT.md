# CostWatcher Deployment Guide

CostWatcher is designed to be easily deployed on any infrastructure that supports Docker. The application is a unified monorepo where the frontend (React) is statically compiled and served by the Express backend in production.

## Environment Variables

Before deploying, you must provide the following environment variables. In Docker, these are passed directly to the container.

| Variable | Description | Example |
|----------|-------------|---------|
| `NODE_ENV` | Must be `production` | `production` |
| `DEPLOYMENT_MODE` | `self_hosted` (default) or `cloud` (strict multi-tenant SaaS defaults) | `self_hosted` |
| `SIGNUP_MODE` | `first_org_only` (default in self-hosted), `open` (default in cloud), or `closed` | `first_org_only` |
| `AUTO_MIGRATE` | Run Postgres migrations automatically on container boot (uses advisory lock) | `true` |
| `TRUST_PROXY` | Reverse proxy hops (`1`, `true`, `false`); defaults to `1` in production | `1` |
| `USAGE_RETENTION_DAYS` | Days to retain raw `usage_events` (`0` = keep forever; rollups are preserved) | `0` |
| `METRICS_TOKEN` | Optional bearer token for Prometheus `GET /metrics` scraping | `openssl rand -hex 24` |
| `OIDC_ISSUER_URL` | Optional OIDC issuer URL (Okta, Google, Keycloak, Authentik, Entra ID) | `https://accounts.google.com` |
| `OIDC_CLIENT_ID` | OIDC client ID | `your-client-id` |
| `OIDC_CLIENT_SECRET` | OIDC client secret | `your-client-secret` |
| `OIDC_CALLBACK_URL` | OIDC callback URL (defaults to `${FRONTEND_URL}/api/v1/auth/oidc/callback`) | `https://costwatcher.example.com/api/v1/auth/oidc/callback` |
| `OIDC_DISPLAY_NAME` | Button label shown on login screen (`Sign in with <name>`) | `Okta` |
| `OIDC_AUTO_PROVISION` | Auto-create `team_member` on first SSO login in single-org self-hosted mode | `false` |
| `DATABASE_URL` | PostgreSQL connection string | `postgres://user:pass@host:5432/db` |
| `DATABASE_POOL_SIZE` | Max number of DB connections | `10` |
| `DATABASE_SSL` | Enable TLS for managed Postgres (auto-detected if `sslmode=require` is in URL) | `false` |
| `REDIS_URL` | Redis connection string | `redis://user:pass@host:6379` |
| `FRONTEND_URL` | The public URL of your instance (used for CORS) | `https://costwatcher.yourdomain.com` |
| `JWT_SECRET` | **Required in prod.** Random secret for signing access tokens | `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | **Required in prod.** 64-char hex key (or passphrase) for AES-256-GCM provider key encryption | `openssl rand -hex 32` |
| `JWT_ACCESS_EXPIRY` | How long short-lived access tokens last | `15m` |
| `JWT_REFRESH_EXPIRY` | How long refresh sessions last | `7d` |
| `PROXY_MAX_BODY_SIZE` | Max request payload size on `/proxy/*` | `25mb` |
| `PROXY_INJECT_STREAM_USAGE` | Auto-inject OpenAI `stream_options.include_usage` for streamed calls | `true` |
| `PORT` | The port the server listens on | `3000` |
| `SLACK_WEBHOOK_URL` | Webhook URL for Slack alerts | `https://hooks.slack.com/services/...` |
| `SMTP_HOST` | SMTP server for email alerts (e.g. SendGrid, Mailgun) | `smtp.sendgrid.net` |
| `SMTP_PORT` | SMTP port (usually 587 or 465) | `587` |
| `SMTP_USER` | SMTP username | `apikey` |
| `SMTP_PASS` | SMTP password | `super-secret-smtp-password` |
| `ALERT_FROM_EMAIL` | Sender email address for alerts | `alerts@costwatcher.yourdomain.com` |
| `ANOMALY_CHECK_INTERVAL_MIN`| How often the anomaly cron job runs | `15` |
| `ANOMALY_THRESHOLD` | Sensitivity multiplier for spike detection | `2.0` |
| `ANOMALY_MIN_SAMPLES` | Minimum daily data points needed before detecting anomalies | `7` |
---

## Deployment Option 1: One-Command Self-Hosted Docker Compose (Recommended)

Using prebuilt GHCR images with automatic database migrations and optional Caddy HTTPS:

1. Copy `.env.example` to `.env` and set strong random values for `JWT_SECRET` and `ENCRYPTION_KEY` (`openssl rand -hex 32`).
2. Start CostWatcher (auto-runs Postgres migrations safely on boot):
   ```bash
   docker compose -f docker-compose.selfhost.yml up -d
   ```
   To include automatic Let's Encrypt TLS via Caddy, set `COSTWATCHER_DOMAIN=costwatcher.yourdomain.com` and `FRONTEND_URL=https://costwatcher.yourdomain.com` in `.env`, then run:
   ```bash
   docker compose -f docker-compose.selfhost.yml --profile tls up -d
   ```
3. Verify readiness at `http://localhost:3000/ready` (checks both Postgres and Redis) and complete the initial admin setup in your browser.

> Building from source instead? Use `docker compose -f docker-compose.prod.yml up --build -d`.

---

## Operations Runbook (Backups, Secret Rotation & Prometheus)

### PostgreSQL Backup & Restore
```bash
# Backup
docker compose -f docker-compose.selfhost.yml exec -T postgres \
  pg_dump -U costwatcher -Fc costwatcher > costwatcher-$(date +%F).dump

# Restore
docker compose -f docker-compose.selfhost.yml exec -T postgres \
  pg_restore -U costwatcher -d costwatcher --clean --if-exists < costwatcher-2026-12-16.dump
```

### Rotating `ENCRYPTION_KEY`
Re-encrypt all stored upstream provider keys atomically inside a transaction:
```bash
# Dry run first
docker compose -f docker-compose.selfhost.yml exec \
  -e OLD_ENCRYPTION_KEY="<old-hex-key>" \
  -e NEW_ENCRYPTION_KEY="<new-hex-key>" \
  app npm run key:rotate:prod --workspace=@costwatcher/server -- --dry-run

# Apply rotation, then update ENCRYPTION_KEY in .env and restart `app`
docker compose -f docker-compose.selfhost.yml exec \
  -e OLD_ENCRYPTION_KEY="<old-hex-key>" \
  -e NEW_ENCRYPTION_KEY="<new-hex-key>" \
  app npm run key:rotate:prod --workspace=@costwatcher/server
```

### Prometheus Metrics
Scrape `GET /metrics` (pass `Authorization: Bearer $METRICS_TOKEN` when `METRICS_TOKEN` is configured) for proxy request rates, latency histograms, prompt-cache hit/miss counts, active SSE subscribers, and BullMQ ingestion queue depths.

---

## Deployment Option 2: Render.com (Managed Free Tier)

For a managed, serverless approach, you can deploy CostWatcher to Render.com using external database providers like Supabase (Postgres) and Upstash (Redis).

1. **Database:** Create a free PostgreSQL database on [Supabase.com](https://supabase.com). Copy the Connection URI.
2. **Cache:** Create a free Redis database on [Upstash.com](https://upstash.com). Copy the Redis URL.
3. **Application:** Create a new "Web Service" on [Render.com](https://render.com), point it to your GitHub repository, and select the **Docker** runtime.
4. **Configuration:** Add all the required Environment Variables in the Render dashboard, pasting in your Supabase and Upstash URIs. Set `FRONTEND_URL` to the `onrender.com` domain they give you.
5. **Migrations:** Once deployed, go to the Render "Shell" tab and run `npm run db:migrate:prod --workspace=@costwatcher/server` to create your database tables and seed default providers + model pricing rules.

Your API proxy will now be available globally!
