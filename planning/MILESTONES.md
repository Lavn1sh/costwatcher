# CostWatcher — Incremental Milestone Plan

> **Purpose:** This document breaks the CostWatcher project into incremental, shippable milestones. Each milestone produces a working, testable artifact. Later milestones build on earlier ones — nothing is thrown away.

---

## Milestone 0 — Project Scaffolding & Dev Environment

**Goal:** Establish the monorepo structure, tooling, and local development environment so every future milestone starts from a working, runnable project.

### Deliverables
- [ ] Monorepo directory structure (see `DIRECTORY_STRUCTURE.md`)
- [ ] `docker-compose.yml` — Postgres 16, Redis (optional queue), and the app services
- [ ] Backend scaffolding (Node/TypeScript with Express or Fastify)
- [ ] Frontend scaffolding (React + Vite + Astryx design system)
- [ ] ESLint, Prettier, TypeScript configs
- [ ] `.env.example` with all required environment variables documented
- [ ] `README.md` with setup instructions (single `docker compose up` to start everything)
- [ ] CI placeholder (GitHub Actions or similar — lint + typecheck)

### Acceptance Criteria
- `docker compose up` starts Postgres + a "Hello World" API + a React shell with Astryx theming
- `npm run dev` in the frontend shows the Astryx-themed shell in the browser
- TypeScript compiles without errors across all packages

### Estimated Effort: 1–2 days

---

## Milestone 1 — Data Model & Database Schema

**Goal:** Design and implement the core relational data model that underpins every feature: orgs, teams, projects, API keys, usage events, cost records, and rollup tables.

### Deliverables
- [ ] Postgres migration files (using a migration tool like `node-pg-migrate` or Prisma Migrate)
- [ ] Tables: `organizations`, `teams`, `projects`, `api_keys`, `providers`, `pricing_rules`, `usage_events`, `cost_records`, `daily_team_cost` (rollup), `budgets`, `alerts`
- [ ] Seed script: creates a demo org with 3 teams, 2 projects each, and scoped API keys
- [ ] Database schema diagram (ERD) checked into docs
- [ ] See `DATABASE_SCHEMA.md` for the full schema reference

### Key Design Decisions
- `usage_events` is append-only; no UPDATEs — treat it like a log
- `pricing_rules` uses `effective_from` / `effective_to` dates for versioned pricing
- `api_keys` stores a hashed key + metadata linking to `team_id` and `project_id`
- Rollup tables (`daily_team_cost`) are incrementally updated, not rebuilt from scratch
- Idempotency enforced via a `provider_request_id` unique constraint on `usage_events`

### Acceptance Criteria
- Migrations run cleanly on a fresh Postgres instance
- Seed script populates realistic demo data
- Can query: "total cost by team for the last 7 days" against the rollup table in <50ms

### Estimated Effort: 2–3 days

---

## Milestone 2 — Pricing Engine & Cost Calculation

**Goal:** Build the pricing engine that maps a raw usage event (provider + model + units consumed) to a dollar cost. This is the core business logic.

### Deliverables
- [ ] `PricingService` — looks up the active pricing rule for a given `(provider, model, effective_date)` tuple
- [ ] `CostCalculator` — computes cost given token counts (or units) and the pricing rule
- [ ] OpenAI pricing configuration (chat completions, embeddings — input/output token pricing)
- [ ] Anthropic pricing configuration (Claude models — input/output token pricing)
- [ ] Unit tests covering: correct cost calculation, pricing version transitions, missing pricing rule fallback
- [ ] Admin API endpoint to manage pricing rules (CRUD)

### Key Design Decisions
- Pricing is stored in the database, **not** hardcoded — prices change, and we need an audit trail
- Cost = `(input_tokens × input_price_per_token) + (output_tokens × output_price_per_token)` for LLM providers
- Extensible: each provider has a `CostAdapter` interface — new providers implement the same contract

### Acceptance Criteria
- Given a usage event `{provider: "openai", model: "gpt-4", input_tokens: 1000, output_tokens: 500}`, returns the correct dollar cost per OpenAI's current pricing
- Pricing rule updates (e.g., price drop on a model) take effect immediately for new events without code changes
- 100% unit test pass rate

### Estimated Effort: 2–3 days

---

## Milestone 3 — Reverse Proxy & Usage Event Ingestion

**Goal:** Build the reverse proxy that sits between client apps and provider APIs. This is the primary data collection mechanism — every API call flows through here.

### Deliverables
- [ ] `ProxyService` — HTTP proxy that accepts requests, authenticates the CostWatcher API key, resolves team/project, swaps in the real provider key, forwards the request
- [ ] Response interceptor — extracts usage metadata (token counts, status code, latency) from the provider's response without blocking the client
- [ ] `IngestionService` — receives raw usage events (async, fire-and-forget from the proxy's perspective), enriches with cost, persists to `usage_events`, updates rollups
- [ ] Provider-specific response parsers: `OpenAIResponseParser`, `AnthropicResponseParser`
- [ ] Health check endpoint for the proxy
- [ ] Integration tests: proxy a real (or mocked) OpenAI request end-to-end

### Data Flow
```
Client → [CostWatcher Proxy] → Provider API
                ↓ (async)
         [Ingestion Service]
                ↓
           [Postgres]
```

### Key Design Decisions
- The proxy responds to the client **before** the usage event is persisted — latency overhead target: <20ms
- API key resolution is cached (in-memory LRU or Redis) to avoid a DB round-trip per request
- Provider key is **never** sent to the client or logged — it's injected server-side

### Acceptance Criteria
- A client can call `POST /proxy/openai/v1/chat/completions` with a CostWatcher API key and get a valid OpenAI response
- The corresponding `usage_event` and `cost_record` appear in the database within 5 seconds
- Proxy adds <20ms overhead (measured via benchmark)
- Invalid/expired CostWatcher API key returns `401`

### Estimated Effort: 4–5 days

---

## Milestone 4 — Dashboard API (Backend)

**Goal:** Build the REST API that serves aggregated cost data, budget status, and alert history to the frontend.

### Deliverables
- [ ] `GET /api/v1/dashboard/cost-over-time` — time-series cost data, filterable by team, project, provider, model, date range
- [ ] `GET /api/v1/dashboard/cost-breakdown` — cost breakdown by dimension (team, provider, model, endpoint)
- [ ] `GET /api/v1/dashboard/budget-status` — current budget utilization per team
- [ ] `GET /api/v1/teams` — list teams with basic metadata
- [ ] `GET /api/v1/alerts` — recent alerts with status
- [ ] `POST /api/v1/budgets` — set/update budget for a team
- [ ] `POST /api/v1/api-keys` — issue a new CostWatcher API key for a team/project
- [ ] Request validation, error handling, and consistent response envelope (`{ data, error, meta }`)
- [ ] API documentation (OpenAPI/Swagger spec)

### Key Design Decisions
- All dashboard queries hit **rollup tables**, not raw `usage_events` — this is the performance strategy
- Response pagination for list endpoints
- Date range defaults: last 30 days if not specified
- All endpoints are org-scoped (org extracted from auth token)

### Acceptance Criteria
- `GET /api/v1/dashboard/cost-over-time?team_id=X&range=7d` returns correct time-series data from rollups
- All endpoints return in <500ms against the seeded dataset (~1M events)
- OpenAPI spec renders correctly in Swagger UI

### Estimated Effort: 3–4 days

---

## Milestone 5 — Dashboard Frontend (Astryx UI)

**Goal:** Build a polished, modern dashboard UI using the Astryx design system that visualizes cost data, budgets, and alerts.

### Deliverables
- [ ] **Layout shell** — sidebar navigation, top bar with org/team selector, responsive layout
- [ ] **Overview page** — total spend KPI cards, cost over time chart (line/area), top spending teams/projects
- [ ] **Team detail page** — cost breakdown by provider/model, usage table, budget burn-down gauge
- [ ] **Alerts page** — alert feed with status (open/acknowledged/resolved), anomaly details
- [ ] **Settings page** — manage teams, API keys, budgets, pricing rules
- [ ] **Charts** — Recharts or Chart.js integration, styled to match Astryx theme
- [ ] Global state management (React Context or Zustand) for org/team context and filters
- [ ] Responsive design — usable on desktop and tablet

### Pages & Components
| Page | Key Components |
|---|---|
| Overview | `KPICard`, `CostTimeSeriesChart`, `TopSpendersTable` |
| Team Detail | `CostBreakdownChart`, `UsageTable`, `BudgetBurndown` |
| Alerts | `AlertFeed`, `AlertDetail`, `AnomalyChart` |
| Settings | `TeamManager`, `APIKeyManager`, `BudgetEditor`, `PricingRuleEditor` |

### Acceptance Criteria
- Dashboard renders with realistic seeded data and all charts populate correctly
- Team selector filters all data on the page
- Date range picker adjusts time-series charts
- Mobile-responsive layout doesn't break at common breakpoints
- Astryx theming applied consistently (typography, color, spacing, components)

### Estimated Effort: 5–7 days

---

## Milestone 6 — Anomaly Detection & Alerting

**Goal:** Implement the scheduled anomaly detection job and the alerting pipeline (Slack + email).

### Deliverables
- [ ] `AnomalyDetectorJob` — runs on a configurable schedule (default: every 15 min)
- [ ] Detection algorithm: rolling window mean + stddev, configurable threshold (default: mean + 2σ)
- [ ] Minimum sample size guard (e.g., at least 7 data points) to avoid false positives on sparse data
- [ ] `AlertingService` — sends alerts to configured Slack webhook and/or email (SendGrid/SMTP)
- [ ] Alert state machine: `open` → `acknowledged` → `resolved` (with timestamps)
- [ ] Idempotency: same anomaly does not trigger duplicate alerts
- [ ] `POST /api/v1/alerts/:id/acknowledge` — mark an alert as acknowledged
- [ ] Budget threshold alerts: fires at 80% and 100% of monthly budget

### Detection Logic
```
For each (team, provider) pair:
  current_period_cost = cost in the last interval (e.g., last 1 hour)
  trailing_mean = mean cost over trailing window (e.g., last 7 days, same hour)
  trailing_stddev = stddev over same window
  if current_period_cost > trailing_mean + (threshold × trailing_stddev):
    → flag anomaly
```

### Acceptance Criteria
- Simulate a 3x spend spike for a team → anomaly detected within one detection cycle
- Slack notification received within 30 seconds of detection
- Duplicate detection does not produce duplicate alerts
- Budget 80%/100% alerts fire correctly
- Acknowledged alerts are not re-sent

### Estimated Effort: 3–4 days

---

## Milestone 7 — Authentication & Authorization

**Goal:** Secure the application with JWT-based auth, org/team/role scoping, and proper access control.

### Deliverables
- [ ] `AuthService` — user registration, login, JWT issuance (access + refresh tokens)
- [ ] Role model: `org_admin`, `team_lead`, `team_member`
- [ ] Middleware: auth guard on all API routes, role-based access control
- [ ] Org-scoped data isolation — every DB query is automatically scoped to the authenticated user's org
- [ ] Frontend: login page, signup page, auth context, protected routes
- [ ] API key management scoped by role (only team_lead+ can create keys)
- [ ] Password hashing (bcrypt), token expiration, refresh flow

### Access Control Matrix
| Action | `org_admin` | `team_lead` | `team_member` |
|---|---|---|---|
| View org-wide dashboard | ✅ | ❌ (own team only) | ❌ (own team only) |
| Create/manage teams | ✅ | ❌ | ❌ |
| Set budgets | ✅ | ✅ (own team) | ❌ |
| Issue API keys | ✅ | ✅ (own team) | ❌ |
| View alerts | ✅ | ✅ (own team) | ✅ (own team) |
| Acknowledge alerts | ✅ | ✅ (own team) | ❌ |

### Acceptance Criteria
- Unauthenticated requests to protected endpoints return `401`
- A `team_member` cannot see another team's data or manage budgets
- JWT refresh flow works without forcing re-login
- Login/signup UI flow works end-to-end

### Estimated Effort: 3–4 days

---

## Milestone 8 — Polish, Demo Prep & Stretch Goals

**Goal:** Harden the system, prepare a compelling demo, and optionally tackle stretch goals.

### Deliverables
- [ ] **Demo seed script** — generates realistic usage data with a visible spend spike for a specific team, so the demo tells a story
- [ ] **Docker Compose production profile** — optimized builds, health checks, restart policies
- [ ] **Error handling audit** — consistent error responses, no unhandled promise rejections, graceful degradation
- [ ] **Performance validation** — dashboard queries <500ms against ~1M events, proxy overhead <20ms
- [ ] **README polish** — architecture diagram, setup guide, demo walkthrough, screenshots
- [ ] **Demo recording** — screen recording of the end-to-end flow (spike → detection → alert → dashboard visualization)

### Stretch Goals (time permitting)
- [ ] CSV/PDF export of cost reports
- [ ] Cost forecasting ("at this rate, you'll hit budget by the 22nd")
- [ ] SDK wrapper for Python/Node
- [ ] Budget enforcement (soft-warn or auto-block at cap)
- [ ] Per-user attribution
- [ ] Additional providers (Twilio, ElevenLabs, AWS Bedrock)
- [ ] Model/endpoint efficiency recommendations

### Acceptance Criteria
- End-to-end demo flow runs without manual intervention: seed → proxy requests → spike → anomaly detected → Slack alert → dashboard shows attributed spike
- All core feature tests pass
- Docker Compose starts all services in <60 seconds on a fresh machine

### Estimated Effort: 3–5 days

---

## Summary Timeline

| Milestone | Description | Est. Effort | Cumulative |
|---|---|---|---|
| **M0** | Project Scaffolding | 1–2 days | 1–2 days |
| **M1** | Data Model & Schema | 2–3 days | 3–5 days |
| **M2** | Pricing Engine | 2–3 days | 5–8 days |
| **M3** | Reverse Proxy & Ingestion | 4–5 days | 9–13 days |
| **M4** | Dashboard API | 3–4 days | 12–17 days |
| **M5** | Dashboard Frontend (Astryx) | 5–7 days | 17–24 days |
| **M6** | Anomaly Detection & Alerting | 3–4 days | 20–28 days |
| **M7** | Authentication & Authorization | 3–4 days | 23–32 days |
| **M8** | Polish & Demo Prep | 3–5 days | 26–37 days |

> **Total estimated effort: 26–37 working days (~5–7 weeks)**

---

## Dependencies Between Milestones

```mermaid
graph TD
    M0[M0: Scaffolding] --> M1[M1: Data Model]
    M1 --> M2[M2: Pricing Engine]
    M1 --> M4[M4: Dashboard API]
    M2 --> M3[M3: Reverse Proxy & Ingestion]
    M4 --> M5[M5: Dashboard Frontend]
    M3 --> M6[M6: Anomaly Detection & Alerting]
    M4 --> M6
    M1 --> M7[M7: Auth & Roles]
    M5 --> M8[M8: Polish & Demo]
    M6 --> M8
    M7 --> M8
```

> **Note:** M4 (Dashboard API) and M3 (Proxy) can be developed in parallel once M1 and M2 are done. M5 (Frontend) and M6 (Anomaly) can also overlap. The critical path is M0 → M1 → M2 → M3 → M6 → M8.

---

## Milestone 9 — Multi-tenant User Management & Advanced Roles

**Goal:** Implement the complex user hierarchy and invitation flows to support self-serve onboarding.

### Deliverables
- [ ] Roles: `Org Owner`, `Org Admin`, `Team Manager`, `Team Member` with strict RBAC enforcement
- [ ] Invitation flow (Invite by email, Accept Invite) and Join Requests
- [ ] Users Module UI: List all users, search, filter, manage roles
- [ ] Advanced Teams Module UI: Detailed team management, add/remove members, budget assignment
- [ ] Full Org Isolation validation

### Estimated Effort: 3–4 days

---

## Milestone 10 — Dynamic Provider Integrations & Cost Attribution

**Goal:** Move away from static `.env` keys to dynamic, user-managed provider connections and introduce tagged cost attribution.

### Deliverables
- [ ] Provider Management UI: Connect OpenAI, Anthropic, Gemini, Groq, etc. via the Settings page
- [ ] Encrypted storage of Provider API keys in Postgres
- [ ] Proxy support for dynamic key lookup per org/team
- [ ] Tag-based Cost Attribution (Project, Feature, Environment) added to `usage_events` and rollups
- [ ] Breakdown by Tags in the Dashboard API and UI

### Estimated Effort: 4–5 days

---

## Milestone 11 — Advanced Alerting, Policies & Notifications

**Goal:** Build a robust policy engine and integrate with external notification channels.

### Deliverables
- [ ] Policy Engine: Define custom rules (e.g., "Alert if daily spend > $X" or "Alert if model Y usage spikes 40%")
- [ ] Alert Severity levels (`Info`, `Warning`, `Critical`)
- [ ] Notification Channels: Slack integration, Discord, Webhooks, Email
- [ ] Notification Settings UI per User and per Team

### Estimated Effort: 3–4 days

---

## Milestone 12 — Forecasting Service & Advanced Analytics

**Goal:** Upgrade the forecasting logic to use advanced statistical models and generate exportable reports.

### Deliverables
- [ ] Dedicated Forecasting Service decoupled from the main API
- [ ] Implement statistical forecasting (Holt-Winters, ARIMA, or advanced Moving Averages)
- [ ] Report Generation: Monthly and Weekly summary reports
- [ ] Export functionality (PDF/CSV) from the Dashboard UI

### Estimated Effort: 4–5 days

---

## Milestone 13 — Audit Logging & Global Search

**Goal:** Add enterprise-grade traceability and navigability.

### Deliverables
- [ ] Audit Log Service: Record every administrative action (invites, budget changes, key generation)
- [ ] Audit Log UI in Settings
- [ ] Global Search Component (Cmd+K / Ctrl+K) to quickly find Users, Teams, Models, and Alerts

### Estimated Effort: 2–3 days

---

## Milestone 14 — Real-time Updates & Final Polish

**Goal:** Transition the static dashboard into a live, real-time control center using Server-Sent Events (SSE) or WebSockets.

### Deliverables
- [ ] WebSocket / SSE implementation for pushing usage/cost updates in real-time
- [ ] Dashboard UI refactored to consume live feeds
- [ ] Rate limiting and REST API quotas for external integrations
- [ ] Security audit (sessions, MFA placeholder)

### Estimated Effort: 3–4 days

---

## Extended Timeline (M9–M14)

> **Additional Effort:** ~19–25 working days. This will complete the transformation of CostWatcher into a commercial SaaS product!
