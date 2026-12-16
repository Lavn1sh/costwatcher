# CostWatcher

[![CI](https://github.com/lavn1sh/costwatcher/actions/workflows/ci.yml/badge.svg)](https://github.com/lavn1sh/costwatcher/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](./LICENSE)
[![Container Image](https://img.shields.io/badge/GHCR-costwatcher-0f172a?logo=docker)](https://github.com/lavn1sh/costwatcher/pkgs/container/costwatcher)

**CostWatcher** is an open-source, **100% self-hostable** LLM reverse proxy and AI FinOps control plane. Sit it between your apps and your AI providers to get real-time cost attribution, monthly budget enforcement, prompt caching, spike alerts, and executive FinOps reports — without handing your API keys or prompts to a third-party SaaS.

> **Privacy by default:** CostWatcher logs **usage metadata only** (provider, model, tokens, latency, status, cost, tags). Prompts and completions are **never stored in PostgreSQL**. Upstream provider keys are encrypted at rest with **AES-256-GCM**.

---

## Dashboard

<img width="1857" height="938" alt="costwatcher-dashboard" src="https://github.com/user-attachments/assets/2431603c-804a-4062-9231-43f825ccc605" />

---

## How It Works

```mermaid
graph LR
    App["Your App / SDK<br/>(OpenAI, Anthropic, Gemini, Vercel AI, LangChain)"]
    Proxy["CostWatcher Proxy<br/>/proxy/&lt;provider&gt;"]
    Redis[("Redis<br/>Hot-path cache, RPM,<br/>Prompt Cache &amp; BullMQ")]
    PG[("PostgreSQL<br/>Usage, Costs, Rollups,<br/>Budgets &amp; RBAC")]
    LLM["AI Providers<br/>OpenAI • Anthropic • Gemini • Groq<br/>OpenRouter • Together • DeepSeek • Ollama/vLLM"]
    Alerts["Alerts &amp; Reports<br/>Slack • Discord • Webhooks<br/>Email • Executive PDF/CSV"]

    App -- "X-CostWatcher-Key<br/>+ X-CostWatcher-Tag-*" --> Proxy
    Proxy -- "1. Auth, RPM, Budget &amp; Cache" --> Redis
    Proxy -- "2. Forward w/ decrypted provider key" --> LLM
    LLM -- "3. JSON / SSE Stream / Binary" --> Proxy
    Proxy -- "4. Async ingestion" --> Redis
    Redis -- "5. Worker persists &amp; rolls up" --> PG
    PG --> Alerts
```

---

## What's Included

| Category | Capabilities |
|---|---|
| **Multi-Provider Proxy** | Drop-in reverse proxy for **OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Together AI, DeepSeek**, and **custom OpenAI-compatible** gateways (Ollama, vLLM, Azure OpenAI). Supports JSON, SSE streaming (with usage injection), and binary/multipart payloads (Whisper, TTS, Images). |
| **Accurate Token & Cost Tracking** | Versioned pricing catalog (global defaults + per-org overrides), automatic prefix matching for dated model snapshots, plus **cached input** and **reasoning token** accounting. |
| **Attribution & Budgets** | Break down spend by **Team, Project, Provider, Model, End-User** (`X-CostWatcher-End-User`), and custom **Tags** (`X-CostWatcher-Tag-*`). Recurring monthly team budgets with **Alert Only** (soft header) or **Hard Block** (`HTTP 429`). |
| **Key Guardrails & Caching** | Scoped team/project API keys (`cw_...`) with optional `allowed_models`, `rate_limit_rpm`, and `expires_at`, plus opt-in Redis exact-match prompt caching. |
| **Alerts & Executive Reports** | Statistical Z-score anomaly detection, hourly budget monitors, custom threshold policies, efficiency tips, and direct delivery to **Slack, Discord, HMAC-SHA256 Webhooks, and SMTP Email**, plus executive **PDF** and **CSV** exports. |
| **Enterprise Self-Hosting** | Role-based access control (`org_owner`, `org_admin`, `team_lead`, `team_member`), audit logs, auto-locked initial setup (`SIGNUP_MODE=first_org_only`), optional **OIDC / SSO** (Okta, Google, Keycloak, Authentik, Entra ID), Prometheus `GET /metrics`, `/health` & `/ready`, and **System Status** diagnostics. |

---

## Self-Hosting Guide (5 Minutes)

### Prerequisites
- Any Linux/macOS server or VPS (1 vCPU / 1 GB RAM is plenty for small-to-medium teams)
- **Docker** and **Docker Compose** (`docker compose version`)

### Step 1 — Download Compose & Environment Files

```bash
git clone https://github.com/lavn1sh/costwatcher.git
cd costwatcher
cp .env.example .env
```

### Step 2 — Set Your Production Secrets

Generate strong random secrets for `JWT_SECRET`, `ENCRYPTION_KEY`, and `POSTGRES_PASSWORD`, then put them in `.env`:

```bash
openssl rand -hex 32   # paste into JWT_SECRET
openssl rand -hex 32   # paste into ENCRYPTION_KEY
openssl rand -hex 16   # paste into POSTGRES_PASSWORD
```

Minimum `.env` values to update before starting:
```env
FRONTEND_URL=http://localhost:3000          # or https://costwatcher.yourdomain.com
JWT_SECRET=<64-char-hex-secret>
ENCRYPTION_KEY=<64-char-hex-secret>
POSTGRES_PASSWORD=<strong-db-password>
```

### Step 3 — Start the Stack

**Option A — Prebuilt Container Image (fastest, recommended):**
```bash
docker compose -f docker-compose.selfhost.yml up -d
```

**Option B — With Automatic Let's Encrypt HTTPS (Caddy):**
Set `COSTWATCHER_DOMAIN=costwatcher.yourdomain.com` and `FRONTEND_URL=https://costwatcher.yourdomain.com` in `.env` (with DNS A record pointing to your server), then run:
```bash
docker compose -f docker-compose.selfhost.yml --profile tls up -d
```

**Option C — Build From Source:**
```bash
docker compose -f docker-compose.prod.yml up --build -d
```

Verify everything is healthy (PostgreSQL migrations run automatically on startup via `AUTO_MIGRATE=true`):
```bash
curl http://localhost:3000/ready
# {"status":"ready","checks":{"postgres":"ok","redis":"ok"}}
```

### Step 4 — Complete Initial Setup in the Browser

1. Open `http://localhost:3000` (or your HTTPS domain).
2. You will see **Initial Admin Setup** — create your organization and `org_owner` account.
   - Because `SIGNUP_MODE=first_org_only` is the self-hosted default, public registration automatically locks as soon as your organization is created. Invite teammates anytime from **Users → Invite User**.
3. Go to **Settings → General → Provider Integrations** and connect your upstream API key (e.g. OpenAI, Anthropic, Gemini, or a local Ollama/vLLM URL).
4. Go to **Teams**, select your **General** team, and click **Generate Key** to get a `cw_...` proxy API key.

### Step 5 — Route Your First LLM Request

Swap `baseURL` in your existing SDK and pass `X-CostWatcher-Key`:

```javascript
import OpenAI from "openai";

const openai = new OpenAI({
  baseURL: "http://localhost:3000/proxy/openai/v1",
  apiKey: "costwatcher-managed",
  defaultHeaders: {
    "X-CostWatcher-Key": process.env.COSTWATCHER_KEY,
    "X-CostWatcher-End-User": "user_42",         // optional: top end-users attribution
    "X-CostWatcher-Tag-env": "production",       // optional: custom cost tags
  },
});

const res = await openai.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "Hello from CostWatcher!" }],
});
```

Refresh your **Dashboard** (or toggle **Enable Live Feed**) — you'll see the request, tokens, latency, and dollar cost appear in real time!

---

## Self-Hosting Essentials & Operations

| Need | How to configure / run |
|---|---|
| **Use local Ollama / vLLM / private Azure gateways** | Set `ALLOW_PRIVATE_PROVIDER_URLS=true` in `.env`, then connect a `custom` provider with `http://host.docker.internal:11434/v1` (or your internal VPC URL). |
| **Connect Slack, Discord, Webhooks, or Email alerts** | Go to **Policies → Add Channel** and click **Test**. For SMTP email alerts, invites, and weekly digests, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `ALERT_FROM_EMAIL`, then verify under **Settings → System → Send Test Email**. |
| **Enable OIDC / SSO (Okta, Google, Keycloak, Authentik)** | Set `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, and `OIDC_DISPLAY_NAME` in `.env`. Optionally set `OIDC_AUTO_PROVISION=true` to auto-create `team_member` accounts on first login. |
| **Scrape Prometheus metrics** | Point Prometheus at `GET /metrics` (optionally set `METRICS_TOKEN=<secret>` to require `Authorization: Bearer <secret>`). |
| **Prune old raw request logs** | Set `USAGE_RETENTION_DAYS=90` (default `0` keeps forever). Daily cost rollups (`daily_team_cost`, `daily_tag_cost`) are always preserved. |
| **Upgrade to a new release** | `docker compose -f docker-compose.selfhost.yml pull && docker compose -f docker-compose.selfhost.yml up -d` (migrations auto-apply safely on boot). |
| **Backup PostgreSQL** | `docker compose -f docker-compose.selfhost.yml exec -T postgres pg_dump -U costwatcher -Fc costwatcher > backup.dump` |
| **Rotate `ENCRYPTION_KEY` without downtime** | Set `ENCRYPTION_KEY_PREVIOUS=<old-key>` + `ENCRYPTION_KEY=<new-key>`, restart, and run `npm run key:rotate:prod --workspace=@costwatcher/server`. |

Full runbooks:
- [Self-Hosted Deployment & Operations Runbook](./docs/DEPLOYMENT.md)
- [SDK & Proxy API Reference](./docs/API_REFERENCE.md) (OpenAI, Anthropic, Gemini, Vercel AI SDK, LangChain, LlamaIndex, Ollama/vLLM)
- [Cloud Multi-Tenant SRE Runbook](./docs/CLOUD_OPERATIONS.md) (for running `DEPLOYMENT_MODE=cloud` with split `api` / `proxy` / `worker` tiers & Stripe billing)
- [Trust & Security Architecture](./docs/TRUST_AND_SECURITY.md)

---

## Local Development & Interactive Demo

```bash
nvm use 24
npm install
cp .env.example .env
docker compose up -d
npm run db:migrate --workspace=@costwatcher/server
npm run dev
```

### Seed the Multi-Role Acme Corp Demo Organization
```bash
npm run db:seed:demo --workspace=@costwatcher/server
```
Creates an idempotent **Acme Corp** workspace with 8 users across `org_owner`, `org_admin`, `team_lead`, and `team_member` roles (password: `password123` — e.g. `owner@acme.com`, `admin@acme.com`, `eng.lead@acme.com`, `alice@acme.com`), 4 teams, projects, scoped proxy keys, budgets, policies, 30 days of multi-provider spend, and live anomaly/budget alerts. Log in at `http://localhost:5173`.

---

## Repository Structure

- `packages/server/` — Express API, multi-provider LLM proxy, BullMQ worker (`worker.ts`), distributed-locked cron jobs, PostgreSQL migrations, OpenAPI 3.0 explorer (`/api/docs`), and ops CLIs (`key:rotate`, `bench:proxy`, `canary`)
- `packages/web/` — React 19, Vite 8 (code-split), Recharts, Astryx UI (light & dark themes)
- `packages/sdk/` — Lightweight Node (`@costwatcher/sdk`) and Python SDK helpers
- `planning/` — Product requirements, architecture, and completed Phases 1–13 roadmap ([SELF_HOSTED_TO_SAAS_PLAN.md](./planning/SELF_HOSTED_TO_SAAS_PLAN.md))

## Security & Contributing

- Found a security issue? See [SECURITY.md](./SECURITY.md).
- Want to contribute? See [CONTRIBUTING.md](./CONTRIBUTING.md).
- Licensed under the **MIT License** — see [LICENSE](./LICENSE).
