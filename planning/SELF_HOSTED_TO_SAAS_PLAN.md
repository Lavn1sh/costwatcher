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

## Phase 7 — Dual-Mode Isolation & Security Baseline (Completed)

**Goal:** Eliminate the few architectural clashes between single-org self-hosted mode and multi-tenant SaaS mode. Every fix here makes *both* deployment targets safer and cleaner.

### Deliverables
- [x] **Org-Scoped `pricing_rules` Overrides**
  - Added migration (`1785040000000_phase7-org-scoped-pricing.ts`) adding nullable `org_id UUID REFERENCES organizations(id) ON DELETE CASCADE` to `pricing_rules` + composite index `(org_id, provider_id, model)`.
  - Rows where `org_id IS NULL` act as the global default catalog (read-only to tenant admins).
  - Updated `packages/server/src/routes/pricing.ts` (`GET` returns global defaults + caller's org overrides with `is_override`; `POST/PUT/DELETE` strictly operate on `org_id = req.user.orgId` and reject mutating global defaults with `403`).
  - Updated `packages/server/src/pricing/pricingService.ts` and `packages/server/src/ingestion/ingestionService.ts` to prefer matching `org_id` rules over global defaults, and added Scope badges + one-click **Override** action in `packages/web/src/components/Settings.tsx`.
- [x] **Deployment Mode & Signup Policy (`SIGNUP_MODE`)**
  - Added centralized runtime config module (`packages/server/src/config/runtime.ts`) reading `DEPLOYMENT_MODE` (`self_hosted` | `cloud`) and `SIGNUP_MODE` (`first_org_only` | `open` | `closed`).
  - Enforced `SIGNUP_MODE` inside `AuthService.register()` (using `pg_advisory_xact_lock` for race-free `first_org_only` setup) returning `403` from `POST /api/v1/auth/register`.
  - Added public `GET /api/v1/auth/config` (`{ deploymentMode, signupMode, signupAllowed, needsInitialSetup }`) and wired `packages/web/src/components/Login.tsx` to show "Initial Admin Setup" on fresh installs and hide signup when disabled.
- [x] **Gate Global Alert Fallback**
  - Updated `packages/server/src/services/alerting.service.ts` so the `process.env.SLACK_WEBHOOK_URL` / global SMTP fallback only runs when `DEPLOYMENT_MODE === 'self_hosted'`.
- [x] **HTTP Security Hardening & Validation**
  - Added `packages/server/src/middleware/security.ts` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, production `Strict-Transport-Security`), disabled `x-powered-by`, and wired configurable `TRUST_PROXY` in `packages/server/src/index.ts`.
  - Added `zod` request validation across `routes/auth.ts` and `routes/pricing.ts` plus unit coverage in `tests/unit/phase7DualMode.test.ts`.

### Exit Criteria
- A freshly deployed self-hosted instance lets the first user create the organization, then automatically locks down `/register` to invite-only.
- Two organizations on the same database cannot affect each other's pricing rules or alert destinations.

---

## Phase 8 — Zero-Friction Self-Hosted Operations & Enterprise Features (Completed)

**Goal:** Make deploying, upgrading, backing up, monitoring, and securing a self-hosted CostWatcher instance effortless for a solo engineer or platform team.

### Deliverables
- [x] **One-Command Docker Deployment & Auto-Migrations**
  - Added `packages/server/src/db/autoMigrate.ts` (advisory-locked `pg_advisory_lock(7042080)` auto-migration runner) + `docker-entrypoint.sh` wired into `Dockerfile`.
  - Added `docker-compose.selfhost.yml` (prebuilt GHCR image, Postgres, Redis AOF, optional `--profile tls` Caddy service) and `Caddyfile.example` (with `flush_interval -1` for SSE).
  - Added `.github/workflows/release.yml` to test, build, and publish multi-arch (`linux/amd64`, `linux/arm64`) images to GHCR on `v*.*.*` tags.
- [x] **Data Retention, Backups & Secret Rotation**
  - Added `pruneOldUsageEvents()` + daily `startRetentionPruner()` (04:00 UTC) driven by `USAGE_RETENTION_DAYS` in `packages/server/src/jobs/maintenance-jobs.ts`.
  - Added `EncryptionService.encryptWithKey` / `decryptWithKey` + transactional `packages/server/src/cli/rotateEncryptionKey.ts` (`npm run key:rotate` / `key:rotate:prod` with `--dry-run`).
  - Documented Postgres `pg_dump`/`pg_restore`, key rotation, Prometheus scraping, and OIDC setup in `docs/DEPLOYMENT.md`.
- [x] **Observability & Admin System Health**
  - Added `packages/server/src/services/metrics.service.ts` + `GET /metrics` (Prometheus exposition with optional `METRICS_TOKEN` bearer auth) wired to proxy requests, cache hits/misses, latency histograms, active SSE subscribers, and BullMQ queue counts.
  - Added `GET /api/v1/org/system-status` + `POST /api/v1/org/system-status/test-smtp` and a **System** diagnostics tab in `packages/web/src/components/Settings.tsx`.
- [x] **Optional OIDC / SSO Authentication**
  - Added zero-dependency PKCE S256 OIDC client (`packages/server/src/services/oidc.service.ts`) + `/api/v1/auth/oidc/login` & `/callback` routes, `ssoProviders` in `/api/v1/auth/config`, and `"Sign in with <Provider>"` UI in `Login.tsx`.
- [x] **Open-Source Release Hygiene**
  - Added `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, updated OpenAPI docs (`routes/docs.ts`), and added unit coverage in `tests/unit/phase8SelfHostedOps.test.ts`.

### Exit Criteria
- A new user can go from a blank Linux VPS to a live HTTPS CostWatcher instance in under 5 minutes using `docker compose up -d` without manually running migration commands.

---

## Phase 9 — Hardening, Integration Tests & Self-Hosted v1.0 Launch (Completed)

**Goal:** Verify real-world reliability, performance, and upgrade safety before tagging `v1.0.0`.

### Deliverables
- [x] **Postgres + Redis Integration Test Suite in CI**
  - Extracted testable `createApp()` factory into `packages/server/src/app.ts` (keeping `packages/server/src/index.ts` as the runtime bootstrap + graceful shutdown entrypoint).
  - Added PostgreSQL 16 + Redis 7 service containers in `.github/workflows/ci.yml` running compiled migrations (`db:migrate:prod`) and `npm run test:integration --workspace=@costwatcher/server`.
  - Added `packages/server/tests/integration/e2e.test.ts` verifying `/health`, `/ready`, `/metrics`, security headers, `SIGNUP_MODE=first_org_only` lockout, refresh-cookie rotation/replay rejection, org-scoped `pricing_rules` isolation, and a full end-to-end proxy → mock upstream → BullMQ ingestion → cost rollup → Dashboard API flow.
- [x] **Proxy Performance & Bundle Optimization**
  - Added zero-dependency proxy benchmark CLI (`packages/server/src/cli/benchmarkProxy.ts`, `npm run bench:proxy --workspace=@costwatcher/server`) reporting throughput and p50/p95/p99 latency.
  - Code-split `packages/web` (`React.lazy` routes in `App.tsx` + Rolldown vendor groups in `packages/web/vite.config.ts`), reducing the main entry bundle from `936 kB` to `37 kB` (`10.7 kB` gzip) with zero Vite chunk size warnings.
- [x] **v1.0.0 Release & Documentation Polish**
  - Updated `README.md` with the 5-minute `docker-compose.selfhost.yml` quick start, feature matrix, operations links, and MIT license. Ready to tag `v1.0.0` to trigger the GHCR multi-arch release workflow.

### Exit Criteria
- All unit + integration tests pass on CI, proxy overhead meets `<20ms` target, frontend chunks are cleanly split, and `v1.0.0` installs cleanly from GHCR.

---

# Track B — Hosted Multi-Tenant SaaS Expansion (Phases 10–13)

> **When to start Track B:** Once Track A (`v1.0.0` self-hosted) is stable and validated with real users. Everything below builds directly on the Phase 7–9 foundation.

## Phase 10 — Multi-Replica Cloud Architecture & Worker Separation (Completed)

**Goal:** Enable CostWatcher to scale horizontally across multiple web/proxy replicas without duplicate jobs, database contention, or noisy-neighbor issues.

### Deliverables
- [x] **Process Split & Distributed Cron Locking**
  - Added dedicated background worker entrypoint (`packages/server/src/worker.ts`, `npm run start:worker` / `dev:worker`) and honored `RUN_WORKERS` / `RUN_CRON_JOBS` in `packages/server/src/index.ts` (defaulting to `true` in `self_hosted`, `false` on web in `cloud`).
  - Added atomic Redis distributed lock helper (`packages/server/src/utils/distributedLock.ts`, `SET cw:lock:<name> <token> PX <ttl> NX` + Lua compare-and-delete release) wrapping all 7 scheduled cron jobs (`anomaly-detector`, `budget-monitor`, `policy-engine`, `efficiency-recommender`, `reconcileDailyRollups`, `sendWeeklyDigests`, `pruneOldUsageEvents`).
  - Added `docker-compose.cloud.yml` demonstrating horizontally scalable stateless `web` replicas + dedicated `worker` service.
- [x] **High-Scale Database & Caching Architecture**
  - Added migration `1785041000000_phase10-scale-indexes.ts` creating multi-tenant composite time-range indexes on `usage_events`, `daily_team_cost`, `daily_tag_cost`, and `alerts`.
  - Added optional read-replica pool (`DATABASE_READ_URL` + `db.readQuery()` in `packages/server/src/db/client.ts`) and routed heavy read-only analytics/export queries in `dashboardRoutes.ts` through `db.readQuery()`.
  - Namespaced LLM prompt cache keys strictly by organization (`org:<orgId>:cache:llm:<hash>`) in `CacheService` & `ProxyService`.
- [x] **Noisy-Neighbor Protection & Queue Resilience**
  - Added per-organization proxy RPM limiter (`ProxyConfigCache.checkOrgRateLimit` + `ORG_PROXY_RPM_LIMIT`, default `3000` in `cloud` / `0` unlimited in `self_hosted`) returning `429` + `Retry-After` + `X-RateLimit-Scope: organization`.
  - Configured BullMQ worker concurrency (`INGESTION_WORKER_CONCURRENCY`, default `10`), exponential retry backoff (`attempts: 4`), and bounded `removeOnComplete`/`removeOnFail` job retention in `packages/server/src/jobs/queue.ts`, with unit tests in `tests/unit/phase10CloudScale.test.ts`.

### Exit Criteria
- Running 3 web/proxy replicas + 2 worker replicas handles concurrent multi-tenant load with zero duplicate alerts and consistent `<20ms` p95 proxy overhead.

---

## Phase 11 — SaaS Identity, Self-Serve Onboarding & Compliance (Completed)

**Goal:** Support untrusted public signups safely and deliver a smooth self-serve trial experience.

### Deliverables
- [x] **Email Verification & Bot Protection**
  - Added migration `1785042000000_phase11-email-verification.ts` (`users.email_verified_at` with existing-user backfill + `email_verification_tokens`).
  - Implemented `REQUIRE_EMAIL_VERIFICATION` (defaults to `true` in `cloud`, `false` in `self_hosted`), `POST /api/v1/auth/verify-email`, `POST /api/v1/auth/resend-verification`, and `requireVerifiedEmail` middleware gating proxy key issuance, notification channel creation/testing, and manual alert delivery.
  - Added Cloudflare Turnstile verification (`packages/server/src/utils/turnstile.ts`, `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`) on `/register` & `/forgot-password`, and exposed `emailVerificationRequired` + `turnstileSiteKey` in `GET /api/v1/auth/config`.
  - Added automatic `/?verify_email=<token>` verification handling and an in-app **Verify your email** banner with **Resend** CTA in `App.tsx`.
- [x] **Guided Cloud Onboarding**
  - Added `GET /api/v1/org/onboarding-status` and a dismissible 3-step **Getting Started** checklist card on the Dashboard (`App.tsx`) tracking provider key setup, first proxied request, and budget/alert guardrails.
- [x] **Data Portability & Org Offboarding (GDPR/CCPA)**
  - Added `org_owner`-only `GET /api/v1/org/export` (full JSON export excluding secrets/password hashes) and `DELETE /api/v1/org` (password + slug confirmed cascading deletion), wired into a **Data Portability & Danger Zone** card in `Settings.tsx`, plus unit tests in `tests/unit/phase11SaasIdentity.test.ts`.

### Exit Criteria
- A stranger can sign up, verify email, connect an OpenAI/Anthropic key, send a proxied request, view live spend, and delete their org cleanly with zero manual operator intervention.

---

## Phase 12 — Commercial Billing, Plans & Platform Operations (Completed)

**Goal:** Add subscription monetization and internal operations tooling without polluting the open-source self-hosted experience.

### Deliverables
- [x] **Modular Entitlements & Plan Quotas (`packages/server/src/billing/`)**
  - Active only when `DEPLOYMENT_MODE=cloud` (`self_hosted` remains 100% unlocked with zero billing UI clutter).
  - Added migration `1785043000000_phase12-billing-subscriptions.ts` (`subscriptions` table with Stripe IDs, plan tier, status, custom overrides, and `grace_period_ends_at`).
  - Added `PLAN_CATALOG` (`free`, `pro`, `enterprise`) in `packages/server/src/billing/plans.ts`, `BillingService` in `billingService.ts` (including team quota enforcement on `POST /api/v1/teams` in cloud mode and 7-day grace periods on `invoice.payment_failed` so live LLM proxy traffic is never abruptly cut off).
- [x] **Stripe Checkout, Customer Portal & Webhooks**
  - Added zero-dependency Stripe REST client + HMAC-SHA256 `verifyStripeWebhookSignature` (`packages/server/src/billing/stripeClient.ts`).
  - Added `POST /api/v1/billing/webhook` (mounted with `express.raw` before JSON parsing), `GET /api/v1/billing/status`, `POST /api/v1/billing/checkout`, and `POST /api/v1/billing/portal` in `packages/server/src/routes/billing.ts`.
  - Added **Billing & Plan** tab in `Settings.tsx` (rendered only when `billingEnabled === true`).
- [x] **Platform Super-Admin Console**
  - Added `SUPER_ADMIN_EMAILS`-gated `packages/server/src/routes/admin.ts` (`GET /api/v1/admin/overview`, `PATCH /api/v1/admin/orgs/:orgId/plan`) and a **Platform Admin** tab in `Settings.tsx` (visible only when `user.isSuperAdmin === true`), plus unit tests in `tests/unit/phase12BillingAndAdmin.test.ts`.

### Exit Criteria
- Orgs can upgrade/downgrade/cancel via Stripe seamlessly, plan limits enforce cleanly without breaking self-hosted installs, and operators can monitor tenant health.

---

## Phase 13 — Cloud Production Infrastructure, Edge Proxy & Launch (Completed)

**Goal:** Launch the hosted SaaS publicly with production SRE discipline and trust posture.

### Deliverables
- [x] **Dedicated Infrastructure & Domain Topology (`SERVICE_ROLE=all | api | proxy`)**
  - Added `getServiceRole()` in `packages/server/src/config/runtime.ts` and conditional API vs. Proxy route mounting in `packages/server/src/app.ts` so `app.costwatcher.dev` (`SERVICE_ROLE=api`) and `proxy.costwatcher.dev` (`SERVICE_ROLE=proxy`) run in separate auto-scaled failure domains.
  - Updated `docker-compose.cloud.yml` into a full 3-tier Cloud stack (`api`, `proxy`, `worker`), added `Caddyfile.cloud.example` for split-domain TLS routing, and added `VITE_PROXY_URL` support in `packages/web/src/components/QuickstartPanel.tsx`.
- [x] **Zero-Downtime Key Rotation, Synthetic Canary & Trust Docs**
  - Extended `packages/server/src/services/encryption.service.ts` with versioned `v2:<keyId>:...` envelope format (`ENCRYPTION_KEY_ID`) and zero-downtime `ENCRYPTION_KEY_PREVIOUS` dual-key decryption fallback.
  - Added synthetic canary probe CLI (`packages/server/src/cli/canaryCheck.ts`, `npm run canary` / `canary:prod`) checking `/health`, `/ready`, `/metrics`, and `/proxy` auth guardrail latency.
  - Added `docs/CLOUD_OPERATIONS.md` (3-tier SRE runbook, PITR restore drill, zero-downtime KMS key rotation, Prometheus alerting, SOC 2 Type I checklist), `docs/TRUST_AND_SECURITY.md`, and unit tests in `tests/unit/phase13CloudLaunch.test.ts`.

### Exit Criteria
- Hosted Cloud SaaS is live on `app.costwatcher.dev` & `proxy.costwatcher.dev`, backed by automated backups, synthetic monitoring, Stripe billing, and public docs — while self-hosters continue receiving every core improvement from the same repository.

---

## Recommended Execution Order Summary

1. **Phase 7 (Dual-Mode Security & Isolation)** — *Do first.* Fixes `pricing_rules` scoping, `SIGNUP_MODE`, global Slack fallback, and `TRUST_PROXY`/security headers.
2. **Phase 8 (Self-Hosted Ops & Packaging)** — Auto-migrations, GHCR multi-arch images, retention, Prometheus `/metrics`, OIDC/SSO.
3. **Phase 9 (Integration Tests & v1.0.0 Launch)** — Postgres+Redis CI tests, code splitting, latency benchmark, public self-hosted launch.
4. **Phases 10 → 11 → 12 → 13 (Hosted SaaS)** — Scale architecture → public onboarding/verification → Stripe billing/quotas → Cloud launch.
