# CostWatcher — Self-Hosted to Hosted SaaS Master Plan

> **Purpose:** Phased technical and product roadmap to take CostWatcher from its current state (Phases 1–6 + UI Polish complete) to a **production-grade open-source Self-Hosted v1.0 release**, and then cleanly layer a **Hosted Multi-Tenant Cloud SaaS** on top of the exact same codebase without maintaining two forks.
>
> **Prerequisite Context:** See [ROADMAP.md](./ROADMAP.md) for completed Phases 1–6 and the UI/Alerting/PDF polish pass.

---

## Core Architectural Strategy: One Codebase, Two Modes

CostWatcher already enforces `org_id` partitioning across its core tables and RBAC routes. Rather than splitting into two repositories, the application uses a single open-source core controlled by explicit environment flags:

| Environment Variable | Self-Hosted Default | Cloud SaaS Default | Purpose |
|---|---|---|---|
| `DEPLOYMENT_MODE` | `self_hosted` | `cloud` | Toggles self-hosted conveniences vs. strict SaaS multi-tenancy & billing UI |
| `SIGNUP_MODE` | `first_org_only` | `open` | `first_org_only` locks public signup after initial admin setup; `open` allows self-serve org creation; `closed` is invite-only |
| `AUTO_MIGRATE` | `true` | `false` | Auto-runs Postgres migrations on container boot (self-hosted) vs. explicit CI/CD migration step (cloud) |
| `RUN_WORKERS` | `true` | `false` (on web) / `true` (on worker) | Enables single-container self-hosting or horizontally scaled cloud web + dedicated worker replicas |
| `RUN_CRON_JOBS` | `true` | `false` (on web) / `true` (on worker) | Prevents duplicate cron executions when scaling web/proxy horizontally |
| `ALLOW_PRIVATE_PROVIDER_URLS` | `true` (opt-in) | `false` | Allows self-hosters to proxy to internal vLLM/Ollama/VPC gateways while blocking SSRF in cloud |
| `TRUST_PROXY` | `1` (configurable) | `true` / hop count | Ensures `express-rate-limit` and logs capture real client IPs behind Nginx/Caddy/Cloudflare |

---

# Track A — Production-Ready Self-Hosted Release (Phases 7–9)

## Phase 7 — Dual-Mode Isolation & Security Baseline

**Goal:** Eliminate the few architectural clashes between single-org self-hosted mode and multi-tenant SaaS mode. Every fix here makes *both* deployment targets safer and cleaner.

### Deliverables
- [ ] **Org-Scoped `pricing_rules` Overrides**
  - Add migration adding nullable `org_id UUID REFERENCES organizations(id) ON DELETE CASCADE` to `pricing_rules` (plus partial indexes on `(provider_id, model, org_id)`).
  - Rows where `org_id IS NULL` act as the global default catalog (read-only to tenant admins).
  - Update `packages/server/src/routes/pricing.ts`:
    - `GET /api/v1/pricing-rules` returns global defaults + the caller's org-specific overrides (marking `is_override: boolean`).
    - `POST / PUT / DELETE` operate strictly on `org_id = req.user.orgId` rows so Tenant A can never mutate Tenant B's pricing.
  - Update `packages/server/src/ingestion/ingestionService.ts` cost lookup to prioritize matching `org_id = $orgId` rules before falling back to `org_id IS NULL` defaults.
- [ ] **Deployment Mode & Signup Policy (`SIGNUP_MODE`)**
  - Add centralized runtime config module (`packages/server/src/config/runtime.ts`) reading `DEPLOYMENT_MODE` and `SIGNUP_MODE`.
  - Enforce `SIGNUP_MODE` in `POST /api/v1/auth/register` (`packages/server/src/routes/auth.ts`):
    - `closed` → reject with `403 Registration is disabled. Request an invite from an administrator.`
    - `first_org_only` → allow signup only when `SELECT COUNT(*) FROM organizations` is `0`; reject subsequent public signups with `403`.
    - `open` → allow public org registration.
  - Add public `GET /api/v1/auth/config` returning `{ deploymentMode, signupAllowed, needsInitialSetup, ssoProviders }`.
  - Update `packages/web/src/components/Login.tsx` to query `/api/v1/auth/config`: show a clear "Initial Admin Setup" state when `needsInitialSetup: true`, hide the "Sign up" link when `signupAllowed: false`.
- [ ] **Gate Global Alert Fallback**
  - Update `packages/server/src/services/alerting.service.ts` so the `process.env.SLACK_WEBHOOK_URL` fallback only runs when `DEPLOYMENT_MODE === 'self_hosted'`, preventing accidental cross-tenant alert leakage in multi-tenant deployments.
- [ ] **HTTP Security Hardening & Validation**
  - Add security headers (`helmet` or explicit `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `HSTS` in production).
  - Configure Express `trust proxy` via `TRUST_PROXY` env var so rate limiters and audit logs work accurately behind Nginx/Caddy/Traefik/Cloudflare.
  - Expand `zod` request-body validation across auth, teams, budgets, policies, providers, and pricing routes for consistent `400` validation errors.

### Exit Criteria
- A freshly deployed self-hosted instance lets the first user create the organization, then automatically locks down `/register` to invite-only.
- Two organizations on the same database cannot affect each other's pricing rules or alert destinations.

---

## Phase 8 — Zero-Friction Self-Hosted Operations & Enterprise Features

**Goal:** Make deploying, upgrading, backing up, monitoring, and securing a self-hosted CostWatcher instance effortless for a solo engineer or platform team.

### Deliverables
- [ ] **One-Command Docker Deployment & Auto-Migrations**
  - Add a container entrypoint (`docker-entrypoint.sh`) supporting `AUTO_MIGRATE=true` with a Postgres advisory lock (`pg_advisory_lock`) so migrations run automatically and safely on startup.
  - Ship `docker-compose.selfhost.yml` pulling prebuilt images (`ghcr.io/<owner>/costwatcher:latest`) with an optional Caddy profile (`--profile tls`) for automatic Let's Encrypt HTTPS.
  - Add `.github/workflows/release.yml` to build and publish multi-arch (`linux/amd64`, `linux/arm64`) Docker images to GitHub Container Registry (GHCR) on semver tags (`v*`).
- [ ] **Data Retention, Backups & Secret Rotation**
  - Add configurable retention job (`USAGE_RETENTION_DAYS`, default `0` = keep forever) in `packages/server/src/jobs/maintenance-jobs.ts` that prunes raw `usage_events` older than N days while preserving `daily_team_cost` / `daily_tag_cost` historical rollups.
  - Add CLI utility (`npm run key:rotate --workspace=@costwatcher/server`) to re-encrypt `provider_connections.api_key_encrypted` when rotating `ENCRYPTION_KEY`.
  - Document Postgres backup/restore (`pg_dump` / `pg_restore`) and zero-downtime upgrade steps in `docs/DEPLOYMENT.md`.
- [ ] **Observability & Admin System Health**
  - Add Prometheus metrics endpoint (`GET /metrics`, gated by optional `METRICS_TOKEN`): proxy request totals by provider/status, proxy latency histogram, cache hit/miss counters, BullMQ queue depth/failures, and active SSE connections.
  - Add a **System Status** panel in `Settings.tsx` (org owner/admin in `self_hosted` mode) showing Postgres/Redis latency, BullMQ queue stats, SMTP test button, and app version.
- [ ] **Optional OIDC / SSO Authentication**
  - Support generic OpenID Connect (`OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_CALLBACK_URL`, `OIDC_DISPLAY_NAME`) compatible with Google Workspace, Okta, Keycloak, Authentik, and Microsoft Entra ID.
  - Add "Sign in with `<Provider>`" button on `Login.tsx` when OIDC is configured, supporting auto-linking by verified email and optional auto-provisioning into the default org.
- [ ] **Open-Source Release Hygiene**
  - Add `LICENSE` (MIT or Apache-2.0), `CONTRIBUTING.md`, `SECURITY.md`, and issue/PR templates.
  - Publish `@costwatcher/sdk` (Node) and `costwatcher` (Python) packaging docs so users can install SDK helpers cleanly.

### Exit Criteria
- A new user can go from a blank Linux VPS to a live HTTPS CostWatcher instance in under 5 minutes using `docker compose up -d` without manually running migration commands.

---

## Phase 9 — Hardening, Integration Tests & Self-Hosted v1.0 Launch

**Goal:** Verify real-world reliability, performance, and upgrade safety before tagging `v1.0.0`.

### Deliverables
- [ ] **Postgres + Redis Integration Test Suite in CI**
  - Add GitHub Actions Postgres 16 + Redis 7 service containers in `.github/workflows/ci.yml`.
  - Add `packages/server/tests/integration/` covering:
    - Fresh migration run (`db:migrate`) + demo seed idempotency
    - Full auth lifecycle (`register` → `SIGNUP_MODE` lockout → `login` → `refresh` rotation & replay revocation → `logout`)
    - End-to-end proxy request (mock upstream) → BullMQ ingestion → `cost_records` & `daily_team_cost` rollups → Dashboard API verification
    - Cross-tenant isolation across two orgs (teams, keys, budgets, alerts, and org-scoped `pricing_rules` overrides)
- [ ] **Proxy Performance & Bundle Optimization**
  - Add a reproducible proxy overhead benchmark script verifying `<20ms` added latency under concurrency (`autocannon` or `k6`).
  - Code-split `packages/web` (`React.lazy` for `Teams`, `Policies`, `Settings`, `Users`, and chart bundles) to eliminate Vite's `>500 kB` chunk warning and speed up initial page loads.
- [ ] **v1.0.0 Release & Documentation Polish**
  - Update `README.md` with quick-start Docker Compose snippet, feature matrix, architecture diagram, and links to OpenAPI docs + SDKs.
  - Tag `v1.0.0`, verify fresh install from published GHCR image, and publish release notes.

### Exit Criteria
- All unit + integration tests pass on CI, proxy overhead meets `<20ms` target, frontend chunks are cleanly split, and `v1.0.0` installs cleanly from GHCR.

---

# Track B — Hosted Multi-Tenant SaaS Expansion (Phases 10–13)

> **When to start Track B:** Once Track A (`v1.0.0` self-hosted) is stable and validated with real users. Everything below builds directly on the Phase 7–9 foundation.

## Phase 10 — Multi-Replica Cloud Architecture & Worker Separation

**Goal:** Enable CostWatcher to scale horizontally across multiple web/proxy replicas without duplicate jobs, database contention, or noisy-neighbor issues.

### Deliverables
- [ ] **Process Split & Distributed Cron Locking**
  - Add dedicated worker entrypoint (`packages/server/src/worker.ts`) and honor `RUN_WORKERS` / `RUN_CRON_JOBS` flags in `packages/server/src/index.ts`.
  - Wrap all 6 scheduled jobs (`anomaly-detector`, `budget-monitor`, `policy-engine`, `efficiency-recommender`, `reconcileDailyRollups`, `sendWeeklyDigests`) in a Redis distributed lock (`SET cw:lock:<job> <instanceId> NX PX <ttl>`) so even multi-worker deployments never fire duplicate alerts or digests.
- [ ] **High-Scale Database & Caching Architecture**
  - Partition `usage_events` and `cost_records` by month (Postgres declarative range partitioning) with automated partition creation + cold archival for older partitions.
  - Add optional read-replica support (`DATABASE_READ_URL`) to route heavy dashboard analytics/export queries away from the primary write instance.
  - Audit all Redis keys (`proxyCache.ts`, `cache.service.ts`, rate limiters) to enforce strict `org:<orgId>:` key namespacing everywhere.
- [ ] **Noisy-Neighbor Protection**
  - Enforce per-organization proxy rate limits (configurable by plan tier) in addition to per-key `rate_limit_rpm`.
  - Add BullMQ concurrency & dead-letter monitoring so one tenant's traffic spike cannot stall ingestion for other tenants.

### Exit Criteria
- Running 3 web/proxy replicas + 2 worker replicas handles concurrent multi-tenant load with zero duplicate alerts and consistent `<20ms` p95 proxy overhead.

---

## Phase 11 — SaaS Identity, Self-Serve Onboarding & Compliance

**Goal:** Support untrusted public signups safely and deliver a smooth self-serve trial experience.

### Deliverables
- [ ] **Email Verification & Bot Protection**
  - Add `users.email_verified_at` migration and verification token flow (`POST /api/v1/auth/verify-email`, `/resend-verification`).
  - Gate outbound webhook/alert dispatch and production proxy keys until email is verified (in `cloud` mode).
  - Add Cloudflare Turnstile (or equivalent) + stricter IP rate limits on public `/register` and `/forgot-password` endpoints.
  - Integrate managed transactional email (Resend / Postmark / AWS SES) with SPF/DKIM/DMARC configured.
- [ ] **Guided Cloud Onboarding**
  - Add a dismissible 3-step **Getting Started** checklist card on the Dashboard for brand-new orgs:
    1. Connect an AI provider key (or test with sandbox echo mode)
    2. Create a team API key & send first proxied request (auto-completes when first `usage_event` arrives)
    3. Set a monthly budget & connect Slack/Discord
- [ ] **Data Portability & Org Offboarding (GDPR/CCPA)**
  - Add self-serve **Export Organization Data** (JSON/CSV bundle) and **Delete Organization** (owner-only, password-confirmed, cascading purge of DB rows + Redis cache + Stripe cancellation) in `Settings.tsx`.

### Exit Criteria
- A stranger can sign up, verify email, connect an OpenAI/Anthropic key, send a proxied request, view live spend, and delete their org cleanly with zero manual operator intervention.

---

## Phase 12 — Commercial Billing, Plans & Platform Operations

**Goal:** Add subscription monetization and internal operations tooling without polluting the open-source self-hosted experience.

### Deliverables
- [ ] **Modular Entitlements & Plan Quotas (`packages/server/src/billing/`)**
  - Active only when `DEPLOYMENT_MODE=cloud` and `STRIPE_SECRET_KEY` is configured (self-hosted stays 100% unlocked).
  - Add `subscriptions` table (`org_id`, `stripe_customer_id`, `stripe_subscription_id`, `plan_tier`, `status`, `current_period_end`, `monthly_request_limit`).
  - Define clean tiers (example structure):
    - **Free:** Up to 25k proxied requests/mo, 2 teams, 7-day request log retention
    - **Pro:** Up to 500k requests/mo, unlimited teams/projects, 90-day retention, Slack/Discord/Webhooks, PDF reports
    - **Enterprise:** Custom volume, 1-year+ retention, SSO/OIDC, audit logs, custom SLA / dedicated proxy
  - **Graceful overage policy:** Never silently drop a paying customer's live LLM production traffic on minor overages or a single failed invoice — send grace-period warnings and restrict dashboard/new keys first before hard-capping proxy traffic.
- [ ] **Stripe Checkout, Customer Portal & Webhooks**
  - `POST /api/v1/billing/checkout`, `POST /api/v1/billing/portal`, `GET /api/v1/billing/status`, and signed `POST /api/v1/billing/webhook` (handling `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`).
  - Add **Billing & Plan** tab in `Settings.tsx` (rendered only when `deploymentMode === 'cloud'`).
- [ ] **Platform Super-Admin Console**
  - Add isolated operator endpoints/view (gated by `SUPER_ADMIN_EMAILS` + MFA) showing total active orgs, monthly proxied volume, BullMQ queue health, webhook failure rates, and manual plan/quota overrides.

### Exit Criteria
- Orgs can upgrade/downgrade/cancel via Stripe seamlessly, plan limits enforce cleanly without breaking self-hosted installs, and operators can monitor tenant health.

---

## Phase 13 — Cloud Production Infrastructure, Edge Proxy & Launch

**Goal:** Launch the hosted SaaS publicly with production SRE discipline and trust posture.

### Deliverables
- [ ] **Dedicated Infrastructure & Domain Topology**
  - `costwatcher.dev` — Public marketing site, pricing comparison (Self-Hosted Free vs. Managed Cloud), interactive demo, and docs.
  - `app.costwatcher.dev` — Dashboard & Management API.
  - `proxy.costwatcher.dev` — Dedicated low-latency LLM proxy tier (auto-scaled horizontally, separate failure domain from dashboard).
- [ ] **Cloud SRE, Security & Encryption Management**
  - Envelope encryption backed by cloud KMS (AWS KMS / GCP KMS) for `provider_connections` master key management.
  - Full observability stack: OpenTelemetry traces, Sentry error tracking, synthetic proxy canary checks every 1 minute, public status page, and automated Point-in-Time Recovery (PITR) Postgres backups with quarterly restore drills.
  - Legal & trust artifacts: Terms of Service, Privacy Policy, Data Processing Agreement (DPA), Security page (documenting AES-256-GCM key encryption, zero prompt-body storage when caching is off, and tenant isolation), and SOC 2 Type I readiness checklist.

### Exit Criteria
- Hosted Cloud SaaS is live on `app.costwatcher.dev` & `proxy.costwatcher.dev`, backed by automated backups, synthetic monitoring, Stripe billing, and public docs — while self-hosters continue receiving every core improvement from the same repository.

---

## Recommended Execution Order Summary

1. **Phase 7 (Dual-Mode Security & Isolation)** — *Do first.* Fixes `pricing_rules` scoping, `SIGNUP_MODE`, global Slack fallback, and `TRUST_PROXY`/security headers.
2. **Phase 8 (Self-Hosted Ops & Packaging)** — Auto-migrations, GHCR multi-arch images, retention, Prometheus `/metrics`, OIDC/SSO.
3. **Phase 9 (Integration Tests & v1.0.0 Launch)** — Postgres+Redis CI tests, code splitting, latency benchmark, public self-hosted launch.
4. **Phases 10 → 11 → 12 → 13 (Hosted SaaS)** — Scale architecture → public onboarding/verification → Stripe billing/quotas → Cloud launch.
