# CostWatcher — Database Schema Reference

> **Purpose:** Complete reference for the CostWatcher database schema. All table definitions, relationships, indexes, and design rationale.

---

## Entity Relationship Diagram

```mermaid
erDiagram
    organizations ||--o{ teams : "has many"
    teams ||--o{ projects : "has many"
    teams ||--o{ api_keys : "has many"
    teams ||--o{ budgets : "has many"
    projects ||--o{ api_keys : "has many"
    api_keys ||--o{ usage_events : "attributed via"
    providers ||--o{ pricing_rules : "has many"
    providers ||--o{ usage_events : "source of"
    usage_events ||--|| cost_records : "priced as"
    teams ||--o{ daily_team_cost : "aggregated in"
    teams ||--o{ alerts : "triggered for"
    organizations ||--o{ users : "has many"
    teams ||--o{ team_members : "has many"
    users ||--o{ team_members : "belongs to"
```

---

## Tables

### `organizations`
The top-level tenant. All data is scoped to an org.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK, default `gen_random_uuid()` | |
| `name` | `VARCHAR(255)` | NOT NULL | Org display name |
| `slug` | `VARCHAR(100)` | UNIQUE, NOT NULL | URL-safe identifier |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

---

### `users`
User accounts for dashboard access.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `org_id` | `UUID` | FK → `organizations.id`, NOT NULL | |
| `email` | `VARCHAR(255)` | UNIQUE, NOT NULL | |
| `password_hash` | `VARCHAR(255)` | NOT NULL | bcrypt hash |
| `role` | `VARCHAR(50)` | NOT NULL, CHECK (`org_admin`, `team_lead`, `team_member`) | Org-level role |
| `name` | `VARCHAR(255)` | NOT NULL | |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

---

### `teams`
Organizational unit for cost attribution.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `org_id` | `UUID` | FK → `organizations.id`, NOT NULL | |
| `name` | `VARCHAR(255)` | NOT NULL | |
| `slug` | `VARCHAR(100)` | NOT NULL | Unique within org |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Unique constraint:** `(org_id, slug)`

---

### `team_members`
Join table: users ↔ teams (a user can belong to multiple teams).

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `team_id` | `UUID` | FK → `teams.id`, NOT NULL | |
| `user_id` | `UUID` | FK → `users.id`, NOT NULL | |
| `role` | `VARCHAR(50)` | NOT NULL, CHECK (`team_lead`, `team_member`) | Team-level role |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Unique constraint:** `(team_id, user_id)`

---

### `projects`
Sub-unit within a team for finer-grained attribution.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `team_id` | `UUID` | FK → `teams.id`, NOT NULL | |
| `name` | `VARCHAR(255)` | NOT NULL | |
| `slug` | `VARCHAR(100)` | NOT NULL | Unique within team |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Unique constraint:** `(team_id, slug)`

---

### `api_keys`
CostWatcher-issued API keys that clients use to authenticate with the proxy. Each key is scoped to a team and optionally a project.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `team_id` | `UUID` | FK → `teams.id`, NOT NULL | |
| `project_id` | `UUID` | FK → `projects.id`, NULLABLE | If null, key is team-wide |
| `key_hash` | `VARCHAR(255)` | UNIQUE, NOT NULL | SHA-256 hash of the key |
| `key_prefix` | `VARCHAR(12)` | NOT NULL | First 8 chars for identification (e.g., `cw_a1b2c3d4`) |
| `label` | `VARCHAR(255)` | | Human-readable label |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` | |
| `last_used_at` | `TIMESTAMPTZ` | NULLABLE | |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |
| `revoked_at` | `TIMESTAMPTZ` | NULLABLE | |

**Index:** `key_hash` (used for every proxy request — must be fast)

---

### `providers`
Third-party API providers supported by CostWatcher.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `name` | `VARCHAR(100)` | UNIQUE, NOT NULL | e.g., `openai`, `anthropic` |
| `display_name` | `VARCHAR(255)` | NOT NULL | e.g., `OpenAI`, `Anthropic` |
| `base_url` | `VARCHAR(500)` | NOT NULL | e.g., `https://api.openai.com` |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` | |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

---

### `pricing_rules`
Versioned pricing for provider models/endpoints. Uses `effective_from`/`effective_to` for temporal versioning.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `provider_id` | `UUID` | FK → `providers.id`, NOT NULL | |
| `model` | `VARCHAR(255)` | NOT NULL | e.g., `gpt-4`, `claude-3-opus` |
| `unit_type` | `VARCHAR(50)` | NOT NULL | `token`, `message`, `minute`, `segment` |
| `input_price_per_unit` | `NUMERIC(20, 12)` | NOT NULL | Price per input unit (high precision) |
| `output_price_per_unit` | `NUMERIC(20, 12)` | NOT NULL | Price per output unit |
| `effective_from` | `DATE` | NOT NULL | |
| `effective_to` | `DATE` | NULLABLE | NULL = currently active |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Index:** `(provider_id, model, effective_from)` — for pricing lookups  
**Constraint:** No overlapping date ranges for the same `(provider_id, model)`

---

### `usage_events`
Append-only log of every API call proxied through CostWatcher. The core data table.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `org_id` | `UUID` | FK → `organizations.id`, NOT NULL | Denormalized for query scoping |
| `team_id` | `UUID` | FK → `teams.id`, NOT NULL | |
| `project_id` | `UUID` | FK → `projects.id`, NULLABLE | |
| `api_key_id` | `UUID` | FK → `api_keys.id`, NOT NULL | |
| `provider_id` | `UUID` | FK → `providers.id`, NOT NULL | |
| `model` | `VARCHAR(255)` | | Model used (e.g., `gpt-4`) |
| `endpoint` | `VARCHAR(500)` | NOT NULL | API endpoint called |
| `input_units` | `INTEGER` | NOT NULL, default `0` | e.g., input token count |
| `output_units` | `INTEGER` | NOT NULL, default `0` | e.g., output token count |
| `status_code` | `SMALLINT` | NOT NULL | HTTP status from provider |
| `latency_ms` | `INTEGER` | NOT NULL | Provider response time |
| `provider_request_id` | `VARCHAR(255)` | NULLABLE | Provider's own request ID (for dedup) |
| `metadata` | `JSONB` | default `'{}'` | Any extra provider-specific data |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | When the event was recorded |

**Indexes:**
- `(org_id, created_at)` — primary query pattern
- `(team_id, created_at)` — per-team queries
- `(provider_request_id)` UNIQUE WHERE NOT NULL — idempotency

**Partitioning consideration:** For production scale, partition by `created_at` (monthly).

---

### `cost_records`
Computed cost for each usage event. 1:1 with `usage_events`.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `usage_event_id` | `UUID` | FK → `usage_events.id`, UNIQUE, NOT NULL | |
| `pricing_rule_id` | `UUID` | FK → `pricing_rules.id`, NOT NULL | Which pricing was applied |
| `input_cost` | `NUMERIC(12, 6)` | NOT NULL | Cost for input units |
| `output_cost` | `NUMERIC(12, 6)` | NOT NULL | Cost for output units |
| `total_cost` | `NUMERIC(12, 6)` | NOT NULL | `input_cost + output_cost` |
| `currency` | `VARCHAR(3)` | NOT NULL, default `'USD'` | |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

---

### `daily_team_cost` (Rollup Table)
Pre-aggregated daily cost per team/provider/model. Updated incrementally by the ingestion service.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `org_id` | `UUID` | NOT NULL | |
| `team_id` | `UUID` | NOT NULL | |
| `provider_id` | `UUID` | NOT NULL | |
| `model` | `VARCHAR(255)` | NOT NULL | |
| `date` | `DATE` | NOT NULL | |
| `total_cost` | `NUMERIC(12, 6)` | NOT NULL, default `0` | |
| `total_input_units` | `BIGINT` | NOT NULL, default `0` | |
| `total_output_units` | `BIGINT` | NOT NULL, default `0` | |
| `request_count` | `INTEGER` | NOT NULL, default `0` | |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Unique constraint:** `(team_id, provider_id, model, date)` — upsert target  
**Index:** `(org_id, date)` — for dashboard time-range queries

---

### `budgets`
Monthly budget definitions per team.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `team_id` | `UUID` | FK → `teams.id`, NOT NULL | |
| `month` | `DATE` | NOT NULL | First day of the month (e.g., `2026-07-01`) |
| `amount` | `NUMERIC(12, 2)` | NOT NULL | Budget amount in USD |
| `alert_threshold_pct` | `INTEGER` | NOT NULL, default `80` | Alert at this % |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Unique constraint:** `(team_id, month)`

---

### `alerts`
Anomaly and budget alerts.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `UUID` | PK | |
| `org_id` | `UUID` | NOT NULL | |
| `team_id` | `UUID` | FK → `teams.id`, NOT NULL | |
| `type` | `VARCHAR(50)` | NOT NULL, CHECK (`anomaly`, `budget_warning`, `budget_exceeded`) | |
| `severity` | `VARCHAR(20)` | NOT NULL, CHECK (`info`, `warning`, `critical`) | |
| `status` | `VARCHAR(20)` | NOT NULL, default `'open'`, CHECK (`open`, `acknowledged`, `resolved`) | |
| `title` | `VARCHAR(500)` | NOT NULL | Human-readable summary |
| `details` | `JSONB` | NOT NULL | Anomaly details (expected, actual, threshold, etc.) |
| `notified_at` | `TIMESTAMPTZ` | NULLABLE | When external notification was sent |
| `acknowledged_at` | `TIMESTAMPTZ` | NULLABLE | |
| `resolved_at` | `TIMESTAMPTZ` | NULLABLE | |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` | |

**Index:** `(org_id, status, created_at)` — for alert feed queries

---

## Design Rationale

### Why denormalize `org_id` onto `usage_events` and rollups?
Every dashboard query is scoped by org. Rather than joining through `teams` → `organizations` on every query, we store `org_id` directly. This is a deliberate read-performance optimization for the most common query pattern.

### Why a separate `cost_records` table?
Separating cost from usage events allows re-pricing: if a pricing rule was incorrect, we can recompute `cost_records` without touching the immutable `usage_events` log.

### Why rollup tables instead of materialized views?
Incrementally updated rollup tables (via upsert on ingestion) are more predictable and lower-cost than refreshing materialized views, especially as data grows. The ingestion service updates `daily_team_cost` atomically with each event write.

### Why `NUMERIC` for costs, not `FLOAT`?
Financial data must not have floating-point precision errors. `NUMERIC(12, 6)` gives us dollar-level accuracy to the micro-cent, which is important for token-level pricing (e.g., $0.000003 per token).
