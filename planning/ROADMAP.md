# CostWatcher — Productization & Engineering Roadmap

> **Purpose:** Living roadmap tracking the phases required to evolve CostWatcher from an initial prototype into reliable, self-hostable production software. Keep this file updated as phases and items are completed.

---

## Completed Foundation (Pre-Phase Audit & Hardening)

Completed on 2026-12-14:
- [x] Fixed cross-tenant IDOR vulnerabilities across `routes/teams.ts`, `routes/alerts.ts`, `routes/policies.ts`, `routes/providers.ts`, and `api/dashboardRoutes.ts`
- [x] Fixed `org_owner` lockout on alerts and role escalation in `routes/org.ts` / `routes/invitations.ts`
- [x] Fixed broken Postgres pool transactions (`BEGIN`/`COMMIT`/`ROLLBACK`) in `AuthService` and `InvitationService`
- [x] Added fail-fast production guards for `JWT_SECRET` and `ENCRYPTION_KEY`
- [x] Added migration `1785035000000_fix-schema-and-seed-providers.ts` (`usage_events.end_user_id`, nullable `audit_logs.actor_id`, seeded `openai`/`anthropic`/`gemini`/`groq` providers)
- [x] Fixed proxy upstream path normalization, query-string forwarding, SSE streaming passthrough, and non-JSON response handling
- [x] Added Gemini & Groq ingestion parsers, `provider_request_id` idempotency, `api_keys.last_used_at` tracking, and prefix-based pricing fallback for dated model snapshots
- [x] Debounced policy engine alerts, wired SMTP email delivery in `NotificationService`, fixed anomaly env vars, budget monitor div-by-zero, and forecasting MTD totals
- [x] Fixed Express startup `.env` loading order, rate limiter scoping (`/health` and `/proxy`), JSON 404 for `/api/*` & `/proxy/*`, Postgres SSL toggle, and `docker-compose.prod.yml`
- [x] Wired frontend time-range tabs, fixed Alerts acknowledge/resolve + details rendering, fixed `team_lead` policy creation, and fixed the Node SDK (`packages/sdk/node/index.ts`)

---

## Phase 1 — Complete the Core Product Loop (Completed)

**Goal:** Ensure a freshly deployed CostWatcher instance works end-to-end out of the box—accurately pricing real requests, managing budgets, breaking down spend by team/provider/model, and inspecting individual requests.

### Deliverables
- [x] **Default Pricing Catalog & Pricing Rules CRUD**
  - Idempotent migration (`1785036000000_seed-default-pricing-and-budget-mode.ts`) seeding current model pricing for OpenAI, Anthropic, Gemini, and Groq
  - `GET/POST/PUT/DELETE /api/v1/pricing-rules` (`packages/server/src/routes/pricing.ts`, admin-only, safe delete guard so historical `cost_records` are never cascade-wiped)
  - Model Pricing management tab in Settings UI (`packages/web/src/components/Settings.tsx`, displaying & editing in `$/1M tokens`)
- [x] **Budget Management API, Enforcement Modes & UI**
  - Added `enforcement_mode` (`alert` | `block`) column to `budgets` table
  - `GET/POST/DELETE /api/v1/budgets` (`packages/server/src/routes/budgets.ts`) with org/team RBAC and audit logging
  - Updated proxy budget check (`packages/server/src/proxy/proxyService.ts`) to support soft-warn (`X-CostWatcher-Budget-Warning: exceeded`) vs hard-block (`429`)
  - Monthly Budget management UI per team (`packages/web/src/components/Teams.tsx`) + Monthly Budgets burn-down card on Dashboard (`packages/web/src/App.tsx`)
- [x] **Dashboard Analytics Completeness**
  - Breakdown switcher on Dashboard: By Team / By Provider / By Model
  - Admin Team filter dropdown across Dashboard charts, KPIs, tags, budgets, logs, and CSV exports
  - Paginated `GET /api/v1/dashboard/usage-events` endpoint + Recent Requests table on Dashboard

---

## Phase 2 — Production-Grade Proxy Performance & Reliability (Completed)

**Goal:** Hit the `<20ms` proxy overhead target and handle real-world LLM workloads reliably.

### Deliverables
- [x] **Remove Postgres from the proxy hot path**
  - Moved API key resolution (`packages/server/src/proxy/keyResolver.ts`) and team budget status, cache settings, and encrypted provider keys (`packages/server/src/proxy/proxyCache.ts`) to Redis-backed caching with short TTLs and explicit invalidation on write/revoke/ingestion (storing ciphertext only in Redis, never plaintext keys)
- [x] **Full LLM Payload Compatibility**
  - Raised `/proxy` payload limit to `25mb` (configurable via `PROXY_MAX_BODY_SIZE`) while keeping `/api` at `1mb`, with clean `413` error handling
  - Added binary/multipart passthrough for both requests (e.g., audio transcription / file uploads) and responses (TTS audio, generated images)
  - Added automatic `stream_options: { include_usage: true }` injection for OpenAI/Groq streaming chat completions (`PROXY_INJECT_STREAM_USAGE=true`) and safe Anthropic `message_start` + `message_delta` usage merging
- [x] **Operational Reliability**
  - Graceful shutdown (`SIGTERM`/`SIGINT`) draining cron jobs, HTTP server, BullMQ worker/queue, Redis, and Postgres pool cleanly with a 15s safety timeout
  - Added `GET /health` (liveness + uptime) and `GET /ready` (Postgres `SELECT 1` + Redis `PING` readiness probe)

---

## Phase 3 — Auth, Onboarding & UX Polish (Completed)

**Goal:** Make onboarding effortless and align session security with production standards.

### Deliverables
- [x] **Auth & Session Hardening**
  - Added `refresh_tokens` migration (`1785037000000_add-refresh-tokens.ts`), short-lived 15m access tokens in memory (`AuthContext.tsx`), httpOnly `cw_refresh` cookie rotation with replay/reuse detection, and server-side revocation on `POST /api/v1/auth/logout`
  - Added `POST /api/v1/auth/change-password` (revoking other sessions) and a Security tab in `Settings.tsx` accessible to all roles
  - Resolved multi-team memberships dynamically (`teamIds`) on `/me` and `/refresh`
  - Auto-created a default `"General"` team on organization signup so new users can immediately generate proxy API keys
- [x] **Onboarding & Developer Experience**
  - Added `QuickstartPanel.tsx` with copy-ready snippets (`cURL`, Node OpenAI SDK, Python OpenAI SDK, Anthropic, Gemini) embedded in `Teams.tsx` on key creation and on-demand, plus `last_used_at` timestamps on API key rows
  - Added URL-synced History navigation (`/`, `/teams`, `/alerts`, `/policies`, `/users`, `/settings`) so page reloads and Back/Forward preserve navigation state
  - Added `ToastContext.tsx` and replaced all `window.alert`/`window.confirm` calls across the app with toast notifications, inline invite link banner, and two-step inline confirmation buttons
  - Replaced the placeholder sidebar search box with an interactive `Ctrl/Cmd+K` quick-jump search across pages, teams, and alerts; guarded `Teams.tsx` org-settings call to org admins only

---

## Phase 4 — Verification, Cleanup & Release Packaging (Completed)

**Goal:** Clean repository hygiene, automated test coverage, and repeatable deployments.

### Deliverables
- [x] **Repository Cleanup**
  - Removed 14 committed scratch/debug scripts (`parse-logs.js`, `test-fetch.ts`, `packages/server/migrate-user-cost.ts`, `clear-db.ts`, `reset-password.ts`, `seed-demo.ts`, `seed-my-org.ts`, `register-demo.ts`, `test-*.ts`)
  - Consolidated idempotent dev (`packages/server/src/db/seeds/index.ts`) and demo (`packages/server/src/db/seeds/demo.ts`) seeds with real bcrypt credentials and valid provider/pricing schema
  - Cleaned up `packages/sdk/node` (`@costwatcher/sdk` package metadata, peerDependencies, and `tsconfig.json`) while preserving root `package-lock.json` compatibility
- [x] **Automated Testing & CI**
  - Added Vitest unit test suites in `packages/server/tests/unit/`: `costCalculator.test.ts`, `encryption.test.ts`, `providers.test.ts`, `authMiddleware.test.ts`, and `proxyService.test.ts` (covering key auth, soft/hard budgets, cache HITs, URL normalization, and SSE streaming usage injection)
  - Fixed `packages/server/package.json` `"test": "vitest run"` for non-hanging CI execution
  - Added GitHub Actions CI (`.github/workflows/ci.yml`) running `npm ci`, `npm run build`, `npm run lint --workspace=web`, and `npm test`
  - Fixed `Dockerfile` production image (copies root `package.json`, runs compiled JS migrations via `db:migrate:prod` without needing devDependencies) and updated `docs/DEPLOYMENT.md` & `README.md`

---

## Phase 5 — Ship-Ready FinOps & Gateway Capabilities (Completed)

**Goal:** Close real-world FinOps and gateway gaps so CostWatcher handles modern LLM billing, recurring budgets, project attribution, key guardrails, and diverse providers reliably.

### Deliverables
- [x] **Recurring Monthly Budgets**
  - Added `budgets.recurring` column (`1785038000000_phase5-finops-and-gateway.ts`) and automatic monthly rollover (`ensureCurrentMonthRecurringBudgets()` in `budget-monitor.ts` + `budgets.ts`) so budgets never vanish on the 1st of a new month
  - Exposed recurring toggle in Budgets API & `Teams.tsx`
- [x] **Modern LLM Token Accounting (Cached & Reasoning Tokens)**
  - Added `cached_input_price_per_unit` to `pricing_rules` (seeded for OpenAI/Anthropic/Gemini/DeepSeek), `cached_input_units` & `reasoning_units` to `usage_events`, and `cached_input_cost` to `cost_records`
  - Parsed OpenAI `prompt_tokens_details.cached_tokens` / `reasoning_tokens`, Anthropic `cache_read_input_tokens`, and Gemini `cachedContentTokenCount` / `thoughtsTokenCount`
  - Exposed cached input pricing in Pricing Rules API (`pricing.ts`) & `Settings.tsx`
- [x] **Project-Level Attribution & Per-Key Guardrails**
  - Added Projects CRUD API (`/api/v1/teams/:id/projects`), UI in `Teams.tsx`, and `dimension=project` breakdown + `project_id` filtering on Dashboard (`dashboardRoutes.ts`, `App.tsx`)
  - Enforced per-key `expires_at` (`401`), `allowed_models` (`403`), and Redis `rate_limit_rpm` (`429` + `Retry-After`) in `proxyService.ts` / `proxyCache.ts` and exposed controls in `Teams.tsx`
- [x] **Expanded Providers & Proxy Resilience**
  - Added `openrouter`, `together`, `deepseek`, and `custom` (OpenAI-compatible `custom_base_url` with SSRF host validation) across `providers.ts`, `proxy.ts`, `proxyService.ts`, and `Settings.tsx`
  - Added configurable upstream timeout (`PROXY_UPSTREAM_TIMEOUT_MS` → `504`) and automatic retries (`PROXY_MAX_RETRIES`) on transient `502`/`503`/`504` errors

---

## Phase 6 — Enterprise Auth, Webhooks, Live Feed & Ecosystem (Completed)

**Goal:** Complete the enterprise lifecycle, real-time observability, webhook security, and developer documentation.

### Deliverables
- [x] **Complete Auth & Org Lifecycle**
  - Added `password_reset_tokens` migration (`1785039000000_phase6-enterprise-and-webhooks.ts`), `POST /api/v1/auth/forgot-password` & `/reset-password` (revoking active refresh sessions), Forgot/Reset views in `Login.tsx`, and automatic SMTP invitation emails in `InvitationService`
  - Added guarded `DELETE /api/v1/org/users/:id` (protecting self and last `org_owner`) + inline two-step removal in `Users.tsx`
- [x] **Webhook Security & Test Delivery**
  - Added HMAC-SHA256 webhook signing (`X-CostWatcher-Timestamp` & `X-CostWatcher-Signature`) using auto-generated `signing_secret` on webhook channels + `POST /api/v1/policies/channels/:id/test` + **Test** button in `Policies.tsx`
- [x] **Real-Time Live Feed, Reconciliation & Digests**
  - Added Redis Pub/Sub `RealtimeService` and authenticated SSE `GET /api/v1/dashboard/stream` integrated into Dashboard **Recent Requests** (`Live Feed` toggle in `App.tsx`)
  - Added daily `reconcileDailyRollups()` job (03:00 UTC) and weekly executive spend digest email job (`sendWeeklyDigests()`, Mondays 08:00 UTC) in `maintenance-jobs.ts`
- [x] **API Docs, Python SDK & Dark Mode Polish**
  - Added OpenAPI 3.0 spec + self-contained API Explorer (`GET /api/docs/openapi.json` & `GET /api/docs` in `routes/docs.ts`) with sidebar link
  - Added lightweight Python SDK package (`packages/sdk/python/`) supporting OpenAI & Anthropic clients
  - Added dark-mode contrast rules for native `<select>`, `<option>`, `<input>`, `<pre>`, and `<code>` in `packages/web/src/index.css`

---

## Polish Pass — UI, Dark Mode, Direct Slack/Discord Alerts & Executive PDF (Completed)

- [x] **Dark Mode & UI Polish (`packages/web/src/index.css`, `App.tsx`, `Teams.tsx`, `Settings.tsx`, `Policies.tsx`, `Users.tsx`, `Login.tsx`, `Join.tsx`, `QuickstartPanel.tsx`, `ToastContext.tsx`)**
  - Replaced non-existent/hardcoded light CSS fallbacks (`#fff`, `#f5f5f5`, `#f3f4f6`, green-on-green key box) with explicit `--cw-*` theme tokens driven by `data-cw-theme="light" | "dark"` (persisted in `localStorage`)
  - Wrapped `Login` & `Join` inside `<Theme>`, added Recharts dark-mode tooltip/legend/axis contrast rules, 4-card KPI strip, initials avatar, branded logo mark, `.cw-table`, and `.cw-badge` components
- [x] **Direct User-Connected Slack, Discord, Webhook & Email Alerts (`alerting.service.ts`, `notification.service.ts`, `routes/alerts.ts`, `routes/policies.ts`)**
  - Automatic anomaly, budget, and efficiency alerts now dispatch directly to all active user-connected org/team `notification_channels` (with global env fallback)
  - Added Discord webhook embed support alongside Slack, HMAC-signed Webhooks, and Email
  - Added `POST /api/v1/alerts/:id/notify` + **Send to Slack / Channels** button and connected-channels status banner on the Alerts page
- [x] **Executive PDF Report Redesign (`report.service.ts`, `dashboardRoutes.ts`, `report.test.ts`)**
  - Redesigned PDFKit output with dark-slate header banner, 4 KPI cards, horizontal team budget progress bars, zebra-striped provider & model tables, active alert callouts, and `Page X of Y` footers

---

## Next Phases (Self-Hosted v1.0 → Hosted Multi-Tenant SaaS)

See [SELF_HOSTED_TO_SAAS_PLAN.md](./SELF_HOSTED_TO_SAAS_PLAN.md) for the complete Phases 7–13 roadmap covering dual-mode security/isolation, zero-friction self-hosted packaging (v1.0), and hosted multi-tenant SaaS expansion.
