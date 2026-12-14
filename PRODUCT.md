# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary users:** Engineering leads, backend/platform engineers, and FinOps-minded engineering managers at 10–200 person software companies running production and internal AI workloads across multiple teams.
- **Situation & job:** Multiple product teams call third-party LLM APIs (OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Together, DeepSeek, or self-hosted OpenAI-compatible gateways) using shared organization billing accounts. Users need to stand up CostWatcher quickly, issue scoped proxy API keys per team/project, monitor real-time spend and forecasts, enforce monthly budgets, investigate cost spikes down to individual requests/models/tags, and receive timely alerts before an invoice surprise hits.
- **Secondary audiences (within the same organization):**
  - **Organization Owners (`org_owner`) & Admins (`org_admin`):** Configure provider keys, model pricing rules, org-wide budgets, user invitations/roles, notification channels, and security audit logs.
  - **Team Leads (`team_lead`):** Manage their assigned team's projects, proxy API keys (with model/RPM/expiration guardrails), prompt caching, monthly budgets, policies, and alerts.
  - **Team Members (`team_member`):** Inspect read-only spend, forecasts, top users, request logs, and alerts strictly scoped to their assigned teams.

## Product Purpose

CostWatcher is a lightweight, self-hosted LLM reverse proxy and FinOps control plane that sits between an organization's applications and third-party AI providers. It attributes every API call to the owning organization, team, project, end-user, and custom tags (`X-CostWatcher-Tag-*`), computes accurate real-dollar costs (including cached input and reasoning token accounting), enforces soft or hard monthly budgets, caches repeatable prompts, detects spend anomalies, and delivers alerts and executive reports.

**Success means:** An engineering team can deploy CostWatcher in one Docker Compose stack, swap their LLM SDK `baseURL` to `/proxy/<provider>`, and immediately gain trustworthy real-time attribution, zero-surprise budget protection, actionable spike alerts in Slack/Discord/Email/Webhooks, and finance-ready CSV/PDF chargeback reports.

## Positioning

A **drop-in reverse proxy** combining zero-friction cost attribution, real-time hard/soft budget guardrails, exact-match prompt caching, per-key model/RPM guardrails, and direct Slack/Discord/Webhook/Email alerting — **100% self-hosted in a single Docker Compose stack** (Node.js/Express + React/Vite + PostgreSQL + Redis) with no mandatory external SaaS dependencies.

## Operating Context

- **Integration workflow:** Applications keep using standard OpenAI, Anthropic, Gemini, or OpenAI-compatible SDKs (or the thin Node/Python helpers in `packages/sdk/`) by pointing `baseURL` to CostWatcher and sending `X-CostWatcher-Key`, optional `X-CostWatcher-End-User`, and `X-CostWatcher-Tag-*` headers.
- **Day-to-day rituals:** Platform engineers onboard teams and issue keys; team leads tune monthly recurring budgets (`alert` vs `block`), prompt caching TTLs, and alert channels; on-call/leads triage anomaly and budget alerts in Slack/Discord and drill into the Dashboard's Breakdown charts and Recent Requests / Live SSE Feed; admins export monthly executive PDF/CSV reports for finance and inspect audit logs.
- **Deployment environments:** Local Docker Compose for development/demo, self-hosted VPS (Docker Compose behind Nginx/Caddy TLS), or managed Docker PaaS (e.g., Render + external Postgres/Redis).

## Capabilities and Constraints

- **Confirmed capabilities:**
  - Multi-provider reverse proxy (`openai`, `anthropic`, `gemini`, `groq`, `openrouter`, `together`, `deepseek`, `custom` OpenAI-compatible with SSRF-validated `custom_base_url`), supporting JSON, SSE streaming (with OpenAI `stream_options.include_usage` injection), multipart/binary payloads, upstream timeouts, and transient retries.
  - Redis hot-path caching for API key resolution, team budget state, prompt-cache config, encrypted provider connections, and exact-match LLM response caching.
  - Versioned `pricing_rules` catalog (including `cached_input_price_per_unit`) with prefix matching for dated model snapshots and admin CRUD UI.
  - Recurring monthly team budgets with `alert` (warning header) or `block` (`HTTP 429`) enforcement modes, plus per-key `expires_at`, `allowed_models`, and `rate_limit_rpm` guardrails.
  - Async BullMQ ingestion into append-only `usage_events`, `cost_records`, and incremental `daily_team_cost` / `daily_tag_cost` rollups, plus Redis Pub/Sub live SSE request streaming and daily rollup reconciliation.
  - Automated z-score anomaly detection, hourly budget monitoring, debounced policy rules, efficiency recommendations, direct Slack/Discord/HMAC-signed Webhook/Email alerting, and weekly digest emails.
  - Short-lived JWT access tokens (in-memory) with rotating `httpOnly` refresh cookies, password change/forgot/reset flows, email invitations, strict RBAC across `org_owner`, `org_admin`, `team_lead`, and `team_member`, and security audit logs.
  - Executive PDF FinOps reports, CSV exports, and built-in OpenAPI 3.0 documentation (`/api/docs`).
- **Durable constraints:**
  - **100% self-hostable:** Must operate end-to-end on Docker Compose + PostgreSQL + Redis with no mandatory external cloud or third-party SaaS services.
  - **Strict multi-tenant RBAC isolation & data accuracy:** Every API endpoint, dashboard view, export, SSE stream, and alert must enforce org-level and team-membership isolation and display accurate, live backend figures (never fabricated metrics).
  - **UI framework flexibility:** Currently built with React, Vite, Recharts, and `@astryxdesign/core`, but Astryx is **not** a binding constraint—future design work may extend or replace UI primitives where it improves craft and clarity.
- **Terminology:** Organization, Team, Project, Proxy API Key (`cw_...`), Provider Integration, Model Pricing Rule, Monthly Budget (`Alert Only` / `Hard Block`), Policy, Notification Channel, Alert (`open` / `acknowledged` / `resolved`), Audit Log.
- **Explicitly undecided:** Formal WCAG compliance certification target (good light/dark legibility is expected, no specific legal standard pinned); whether a separate public marketing/landing site will be built alongside the application UI.

## Brand Commitments

- **Name:** CostWatcher
- **Product voice:** Direct, technical, trustworthy FinOps precision — clear numbers, plain operational copy, no marketing fluff inside operational workflows.
- **Existing assets:** Favicon (`packages/web/public/favicon.svg`), icons (`packages/web/public/icons.svg`), README dashboard screenshot (`README.md`).

## Evidence on Hand

- **Real demo dataset:** Idempotent multi-role **Acme Corp** seed (`packages/server/src/db/seeds/demo.ts`) with 8 users across all 4 roles, 4 teams, projects, scoped proxy keys, budgets, policies, 30 days of multi-provider telemetry, recent `usage_events`, and live anomaly/budget/recommendation alerts.
- **Documentation & specs:** `README.md`, `docs/API_REFERENCE.md`, `docs/DEPLOYMENT.md`, `planning/ROADMAP.md`, live OpenAPI spec at `/api/docs`.
- **Absences not to fabricate:** No external customer logos, user testimonials, third-party security certifications (SOC 2 / ISO), published SLA guarantees, or commercial SaaS pricing tiers.

## Product Principles

1. **Attribution trust comes first:** Every dollar shown must trace cleanly to real org/team/project/model/tag records with zero cross-tenant leakage.
2. **Fast, non-intrusive gateway:** Proxying should be drop-in compatible with standard LLM SDKs and keep Postgres off the hot path.
3. **Guardrails before invoice shock:** Surface anomalies, forecasts, and budget burn early in the channels teams already watch (Slack, Discord, Email, Webhooks), with explicit opt-in for hard blocking.
4. **Self-hosted simplicity:** One Docker stack, clear environment defaults, and zero mandatory external vendor lock-in.
5. **Operational clarity over vanity chrome:** Dense FinOps data should scan effortlessly in both light and dark modes with crisp hierarchy and zero decorative noise.
