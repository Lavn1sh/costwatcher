# CostWatcher

**CostWatcher** is a lightweight, open-source, self-hosted LLM reverse proxy and AI FinOps control plane. It sits between your applications and third-party or private LLM providers (OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Together, DeepSeek, or custom OpenAI-compatible gateways) to deliver real-time spend attribution, hard/soft budget enforcement, exact-match prompt caching, anomaly detection, and direct alerting.

It is built from the ground up with strict **multi-tenant organization and team isolation**, supporting both single-company self-hosting (`DEPLOYMENT_MODE=self_hosted`, default) and multi-tenant hosted cloud deployments (`DEPLOYMENT_MODE=cloud`).

---

## Dashboard

<img width="1857" height="938" alt="costwatcher-dashboard" src="https://github.com/user-attachments/assets/2431603c-804a-4062-9231-43f825ccc605" />

---

## Key Capabilities

- **Drop-In Multi-Provider Proxy:** Supports OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Together AI, DeepSeek, and custom OpenAI-compatible gateways (JSON, SSE streaming with usage injection, and binary/multipart payloads).
- **Accurate Token & Cost Accounting:** Versioned pricing catalog with global defaults + per-organization overrides, dated snapshot prefix matching, and cached input / reasoning token accounting.
- **Strict Multi-Tenant RBAC:** Granular roles (`org_owner`, `org_admin`, `team_lead`, `team_member`), team/project scoping, per-key `allowed_models`, `rate_limit_rpm`, and `expires_at` guardrails, plus full audit logging.
- **Budgets & Guardrails:** Recurring monthly team budgets with `alert` (soft warning header) or `block` (`HTTP 429`) enforcement, plus Redis exact-match prompt caching.
- **Anomaly Detection & Direct Alerting:** Statistical Z-score spike detection, threshold policies, efficiency tips, and direct delivery to Slack, Discord, HMAC-SHA256 signed Webhooks, and SMTP Email.
- **Observability & Exports:** Real-time SSE live request feed, executive PDF & CSV reports, Prometheus `GET /metrics`, `/health` & `/ready` probes, OpenAPI 3.0 explorer (`/api/docs`), and Admin System Status diagnostics.
- **Enterprise Auth Ready:** Short-lived JWTs with rotating `httpOnly` refresh cookies, configurable `SIGNUP_MODE` (`first_org_only` / `open` / `closed`), and optional OIDC / SSO (Okta, Google Workspace, Keycloak, Authentik, Entra ID).

---

## 5-Minute Self-Hosted Deployment

```bash
git clone https://github.com/lavn1sh/costwatcher.git
cd costwatcher
cp .env.example .env
# Set strong random secrets for JWT_SECRET and ENCRYPTION_KEY in .env (e.g. `openssl rand -hex 32`)
docker compose -f docker-compose.selfhost.yml up -d
```

- Database migrations run automatically on boot via Postgres advisory lock (`AUTO_MIGRATE=true`).
- Open `http://localhost:3000` to complete the **Initial Admin Setup** (once the first organization is created, public registration automatically locks to invite-only under `SIGNUP_MODE=first_org_only`).
- For automatic HTTPS via Caddy, set `COSTWATCHER_DOMAIN` and `FRONTEND_URL` in `.env` and run `docker compose -f docker-compose.selfhost.yml --profile tls up -d`.

See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for backups, `ENCRYPTION_KEY` rotation, Prometheus scraping, OIDC setup, and managed PaaS deployment.

---

## Local Development

```bash
nvm use 24
npm install
cp .env.example .env
docker compose up -d
npm run db:migrate --workspace=@costwatcher/server
npm run dev
```

### Seed the Multi-Role Acme Corp Demo
```bash
npm run db:seed:demo --workspace=@costwatcher/server
```
Seeds 8 users across `org_owner`, `org_admin`, `team_lead`, and `team_member` roles (password: `password123`, e.g. `owner@acme.com`, `admin@acme.com`, `eng.lead@acme.com`, `alice@acme.com`), 4 teams, scoped proxy keys, budgets, policies, 30 days of telemetry, and live alerts.

---

## Documentation & SDKs

- [API Reference & SDK Setup](./docs/API_REFERENCE.md)
- [Self-Hosted Deployment & Operations Runbook](./docs/DEPLOYMENT.md)
- [Cloud SaaS SRE & Operations Runbook](./docs/CLOUD_OPERATIONS.md)
- [Trust & Security Architecture](./docs/TRUST_AND_SECURITY.md)
- [Self-Hosted → SaaS Master Plan](./planning/SELF_HOSTED_TO_SAAS_PLAN.md)
- [Security Policy](./SECURITY.md) & [Contributing Guide](./CONTRIBUTING.md)
- Node SDK helper: `packages/sdk/node/` | Python SDK helper: `packages/sdk/python/`
- Live OpenAPI 3.0 Explorer: `GET /api/docs`

---

## Repository Structure

- `packages/server/` — Express API, multi-provider LLM proxy, BullMQ worker, cron jobs, Postgres migrations, CLI utilities (`key:rotate`, `bench:proxy`)
- `packages/web/` — React 19, Vite 8 (code-split), Recharts, Astryx UI (light & dark themes)
- `packages/sdk/` — Lightweight Node (`@costwatcher/sdk`) and Python SDK helpers

## License

MIT — see [LICENSE](./LICENSE).
