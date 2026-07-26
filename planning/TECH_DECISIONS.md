# CostWatcher — Technical Decisions Log

> **Purpose:** A living record of key technical decisions, their rationale, alternatives considered, and trade-offs. Refer to this when questioning "why did we do it this way?"

---

## Decision Log

### TD-001: Node.js + TypeScript for Backend

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Use Node.js with TypeScript for the backend (proxy, ingestion, API).

**Rationale:**
- Unified language with the React frontend — one mental model, shared types
- TypeScript gives us strong typing for the complex data model (org → team → project → API key chains)
- Node's async I/O model is a natural fit for the proxy (forwarding requests without blocking)
- Large ecosystem for HTTP proxying, JWT auth, and database access

**Alternatives considered:**
- **Go:** Better raw performance for the proxy layer, but would mean maintaining two languages. Good candidate if proxy latency becomes a bottleneck post-MVP.
- **Python (FastAPI):** Familiar, but less ideal for high-throughput proxying and less natural pairing with React.

**Trade-offs:**
- Node's single-threaded model means CPU-heavy anomaly detection runs could block the event loop — mitigated by running the anomaly detector as a separate process or using worker threads.

---

### TD-002: PostgreSQL as Primary Data Store

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Use PostgreSQL as the sole database.

**Rationale:**
- Relational integrity is critical: `org → team → project → api_key` is a strict hierarchy
- Rollup tables with `UPSERT` handle the time-series aggregation pattern efficiently
- `JSONB` columns provide flexibility for provider-specific metadata without schema sprawl
- `NUMERIC` type ensures financial precision (no floating-point errors on cost calculations)
- Battle-tested, well-documented, free

**Alternatives considered:**
- **TimescaleDB extension:** Adds native time-series features (hypertables, continuous aggregates). Worth revisiting if raw `usage_events` volume exceeds ~10M rows and query performance degrades. Not needed for MVP scale.
- **ClickHouse:** Better for pure analytics, but adds operational complexity and doesn't handle the relational model (orgs, teams, keys) well.
- **MongoDB:** No strong reason — the data is highly relational, not document-shaped.

---

### TD-003: Reverse Proxy as Primary Ingestion

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Ingest usage data by reverse-proxying all provider API calls through CostWatcher.

**Rationale:**
- Language-agnostic: any client that can make an HTTP call can use it
- Centralizes cost calculation in one place
- Natural place to enforce API key scoping and team attribution
- Simpler than maintaining per-language SDK wrappers

**Trade-offs:**
- Adds a network hop to every API call (target: <20ms overhead)
- Clients must change their API base URL
- Streaming responses (SSE from OpenAI) require careful handling in the proxy

**Mitigation:**
- Async event emission: proxy responds to the client immediately, logs usage asynchronously
- API key resolution is cached (LRU or Redis) to avoid DB round-trips

---

### TD-004: Incremental Rollup Tables (not Materialized Views)

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Use manually maintained rollup tables (`daily_team_cost`) updated via `UPSERT` on each ingestion, rather than Postgres materialized views.

**Rationale:**
- Materialized views require a full `REFRESH` which locks the view and scales poorly with data volume
- Incremental upserts are O(1) per event — predictable performance regardless of table size
- Gives us full control over the aggregation logic and update timing
- Dashboard queries hit the rollup table directly — constant-time regardless of raw event count

**Trade-offs:**
- More application code to maintain (the rollup update logic in `rollupUpdater.ts`)
- Risk of rollup/raw divergence if bugs occur — mitigated by a periodic reconciliation job (stretch goal)

---

### TD-005: JWT-based Authentication

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Use JWT access + refresh tokens for dashboard authentication.

**Rationale:**
- Stateless: no server-side session store needed
- Naturally encodes org/team/role claims for authorization
- Industry standard, well-supported libraries
- Works cleanly with the SPA frontend (token stored in memory, refresh via httpOnly cookie)

**Token structure:**
```json
{
  "sub": "user_id",
  "org_id": "...",
  "role": "org_admin",
  "team_ids": ["...", "..."],
  "exp": 1234567890
}
```

**Security considerations:**
- Access token: short-lived (15 min), stored in memory (not localStorage)
- Refresh token: long-lived (7 days), stored as httpOnly, secure, SameSite cookie
- Token rotation on refresh

---

### TD-006: Astryx Design System for Frontend

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Use the Astryx design system (`@astryxdesign/core`, `@astryxdesign/theme-neutral`) for all frontend UI components.

**Rationale:**
- Modern, professional component library — delivers a polished look without extensive custom CSS
- Consistent design language across all dashboard pages
- Theme system allows customization while maintaining visual consistency
- Component-level accessibility built in

---

### TD-007: Anomaly Detection Algorithm

**Date:** Milestone 6  
**Status:** ✅ Accepted

**Decision:** Use a simple rolling-window z-score algorithm for anomaly detection.

**Algorithm:**
```
z_score = (current_value - trailing_mean) / trailing_stddev
if z_score > threshold (default: 2.0):
    flag as anomaly
```

**Rationale:**
- Simple to implement, explain, and debug
- Effective for the primary use case (sudden spend spikes)
- Configurable threshold per team
- No ML dependencies

**Limitations:**
- Does not handle seasonal patterns (e.g., higher usage on weekdays) — would need a more sophisticated model for that
- Minimum sample size guard (7+ data points) prevents false positives on new teams
- Assumes roughly normal distribution of costs — may produce false positives on highly skewed distributions

**Future improvements (stretch):**
- Exponentially weighted moving average (EWMA) for more responsive detection
- Seasonal decomposition for teams with regular patterns
- Configurable per-team sensitivity

---

### TD-008: Monorepo Structure

**Date:** Project start  
**Status:** ✅ Accepted

**Decision:** Use a monorepo with `packages/server` and `packages/web` directories.

**Rationale:**
- Shared TypeScript types between frontend and backend
- Single `docker compose up` starts everything
- Easier to maintain for a single developer / small team
- npm/pnpm workspaces handle dependency management

**Alternatives considered:**
- **Separate repos:** More operational overhead for deployment, harder to keep types in sync
- **Single flat directory:** Gets unwieldy as the project grows

---

## Template for New Decisions

```markdown
### TD-XXX: [Decision Title]

**Date:** [Date]
**Status:** 🔄 Proposed / ✅ Accepted / ❌ Rejected / 🔀 Superseded by TD-YYY

**Decision:** [What we decided]

**Rationale:** [Why]

**Alternatives considered:**
- [Alternative 1]: [Why not]

**Trade-offs:**
- [Trade-off 1]
```
