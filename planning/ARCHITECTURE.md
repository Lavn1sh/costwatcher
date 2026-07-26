# CostWatcher — Architecture Document

## 1. System Overview

```
                     ┌─────────────────────────┐
                     │   Client Applications    │
                     │ (org's services calling  │
                     │  OpenAI / Anthropic /... )│
                     └────────────┬─────────────┘
                                  │ requests routed through
                                  ▼
                     ┌─────────────────────────┐
                     │   CostWatcher Proxy      │
                     │  (intercepts, tags,      │
                     │   forwards, logs)         │
                     └────────────┬─────────────┘
                                  │ usage events
                                  ▼
                     ┌─────────────────────────┐
                     │   Ingestion Service       │
                     │  (validates, enriches,    │
                     │   computes cost)          │
                     └────────────┬─────────────┘
                                  │ writes
                                  ▼
                     ┌─────────────────────────┐
                     │   Postgres (usage_events, │
                     │   cost_records, rollups)  │
                     └────────────┬─────────────┘
                                  │ reads
                     ┌────────────┼─────────────┐
                     ▼                          ▼
          ┌───────────────────┐      ┌────────────────────┐
          │  Anomaly Detector   │      │   Dashboard API     │
          │  (scheduled job)    │      │   (REST/GraphQL)    │
          └─────────┬───────────┘      └──────────┬──────────┘
                    │ triggers                     │ serves
                    ▼                              ▼
          ┌───────────────────┐      ┌────────────────────┐
          │  Alerting Service   │      │  Dashboard Frontend  │
          │ (Slack/email hook)  │      │      (React)         │
          └───────────────────┘      └────────────────────┘
```

## 2. Ingestion Strategy: Reverse Proxy (primary), SDK wrapper (stretch)

**Decision:** Start with a **reverse proxy** as the primary ingestion method.

Rationale:
- Works for any client language without requiring a library integration — the org just points their API base URL at CostWatcher's proxy instead of the provider directly (e.g., `https://proxy.costwatcher.local/openai/v1/...` instead of `https://api.openai.com/v1/...`)
- Centralizes cost calculation logic in one place, rather than duplicating it across per-language SDKs
- Easier to demo and reason about for a portfolio project — one service, one clear data flow

A thin SDK wrapper (Python/Node) is a good stretch goal for teams that want request tagging (team/project) done automatically without custom headers, but it is not required for MVP.

**How team/project attribution works:** each proxied request must carry an API-key-like credential issued by CostWatcher (not the provider's own key). The proxy looks up which team/project that credential belongs to, then swaps in the org's real provider key before forwarding. This is the core multi-tenancy mechanism — see Schema doc for the `api_keys` table.

## 3. Components

### 3.1 CostWatcher Proxy
- Lightweight HTTP service sitting in front of provider APIs
- Responsibilities: authenticate the incoming CostWatcher key, look up owning team/project, forward the request to the real provider (with the real provider key attached server-side), capture response metadata (tokens used, status code, latency), emit a usage event
- Must add minimal latency — do the cost computation *after* forwarding the response back to the client (fire-and-forget event emission), not before

### 3.2 Ingestion Service
- Consumes raw usage events (from the proxy, via an internal queue or direct write)
- Validates and enriches events (attaches team/project, provider, model)
- Computes cost using the versioned pricing table
- Persists to `usage_events` and updates rollup tables for fast dashboard queries

### 3.3 Storage
- **Postgres** as the primary store
- Raw `usage_events` table (append-only, one row per API call)
- Pre-aggregated rollup tables (e.g., `daily_team_cost`) updated incrementally, so dashboard queries don't scan raw events — this is the "show real backend thinking" piece worth highlighting in interviews
- Consider TimescaleDB extension if you want time-series-specific optimizations, but plain Postgres with good indexing is sufficient for MVP scale

### 3.4 Anomaly Detector
- Scheduled job (e.g., every 15 min or hourly)
- For each team/project, computes trailing-window mean and standard deviation of cost, compares to current period
- Flags anomalies exceeding a configurable threshold (e.g., mean + 2×stddev, minimum sample size to avoid false positives on sparse data)
- Writes flagged anomalies to an `alerts` table and triggers the Alerting Service

### 3.5 Alerting Service
- Consumes triggered alerts, sends to configured Slack webhook / email
- Should be idempotent (don't re-send the same alert repeatedly) — track alert state (open/acknowledged/resolved)

### 3.6 Dashboard API + Frontend
- REST (or GraphQL) API serving aggregated cost data, budget status, alert history
- React frontend: time-series charts (cost over time), breakdowns (by team, provider, model, endpoint), budget burn-down visualizations, alert feed

## 4. Tech Stack (proposed)

| Layer | Choice | Why |
|---|---|---|
| Proxy + Ingestion + API | Go or Node/TypeScript | Go if you want to reuse skills from your orchestration engine project; Node/TS if you want a unified language with the frontend |
| Database | PostgreSQL | Relational integrity matters here (org/team/project/key relationships); rollup tables handle the time-series query pattern well enough without a specialized TSDB |
| Queue (optional, for decoupling proxy from ingestion) | Redis Streams or a simple in-process channel for MVP | Avoids the proxy blocking on DB writes; can start simple and add a real queue (e.g., Kafka) as a stretch goal to show distributed-systems chops |
| Frontend | React + a charting library (Recharts or Chart.js) | Straightforward, well-supported |
| Auth | JWT-based, org/team/role scoped | Needed for multi-tenant access control |
| Alerting | Slack Incoming Webhooks, SMTP/SendGrid for email | Low-effort, high-demo-value integrations |
| Deployment | Docker Compose for local/demo; optionally a single cloud VM or free-tier deployment | Keep it simple — this is a portfolio project, not a production SaaS |

## 5. Data Flow (happy path)

1. Client app sends a request to `proxy.costwatcher.local/openai/v1/chat/completions` with its CostWatcher API key
2. Proxy validates the key → resolves team/project → swaps in the real OpenAI key → forwards request
3. Proxy receives the response, extracts token usage from the response body, emits a usage event (async, doesn't block the client response)
4. Ingestion service enriches the event with cost (via pricing table lookup) and writes to `usage_events` + updates rollups
5. Anomaly detector runs on schedule, compares current spend to historical baseline per team
6. If anomaly detected → alert written → Alerting Service notifies Slack/email
7. Dashboard queries rollup tables to render charts, budget burn-down, and alert feed

## 6. Non-Functional Requirements

- **Latency overhead from proxying:** target <20ms added per request (excluding the underlying provider's own latency)
- **Multi-tenant isolation:** every query must be scoped by org/team — no cross-tenant data leakage, enforced at the query layer, not just the UI
- **Idempotency:** re-processing the same usage event (e.g., after a retry) should not double-count cost
- **Extensibility:** adding a new provider should mean adding a new pricing config + response-parsing adapter, not rewriting the ingestion pipeline

## 7. What to Build First (suggested order)

1. Data model + Postgres schema (org, team, project, api_keys, usage_events, cost_records)
2. Pricing table for one provider (OpenAI) with a simple cost calculation function
3. Reverse proxy that forwards OpenAI requests and emits a raw usage event
4. Ingestion service that turns raw events into priced `usage_events` rows + rollups
5. Minimal dashboard API + a single "cost over time per team" chart
6. Anomaly detection job + Slack alert integration
7. Budgets + burn-down visualization
8. Auth/roles, second provider, polish
