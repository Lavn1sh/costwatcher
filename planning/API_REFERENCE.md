# CostWatcher — API Reference

> **Purpose:** Complete reference for the CostWatcher REST API. All endpoints, request/response schemas, and error codes.

---

## Base URL

```
http://localhost:3000/api/v1
```

## Response Envelope

All responses follow a consistent envelope:

```json
{
  "data": { ... },         // Response payload (null on error)
  "error": null,            // Error object (null on success)
  "meta": {                 // Pagination/request metadata
    "page": 1,
    "per_page": 50,
    "total": 200,
    "request_id": "req_abc123"
  }
}
```

### Error Object

```json
{
  "data": null,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "team_id is required",
    "details": [...]
  },
  "meta": { "request_id": "req_abc123" }
}
```

---

## Authentication

All endpoints (except `/auth/*`) require a Bearer token:

```
Authorization: Bearer <jwt_access_token>
```

### `POST /auth/register`
Create a new org + admin user.

**Request:**
```json
{
  "org_name": "Acme Corp",
  "name": "Priya Sharma",
  "email": "priya@acme.com",
  "password": "securepassword123"
}
```

**Response:** `201 Created`
```json
{
  "data": {
    "user": { "id": "...", "email": "priya@acme.com", "role": "org_admin" },
    "org": { "id": "...", "name": "Acme Corp", "slug": "acme-corp" },
    "access_token": "eyJ...",
    "refresh_token": "eyJ..."
  }
}
```

### `POST /auth/login`
**Request:**
```json
{
  "email": "priya@acme.com",
  "password": "securepassword123"
}
```

**Response:** `200 OK`
```json
{
  "data": {
    "user": { "id": "...", "email": "priya@acme.com", "role": "org_admin" },
    "access_token": "eyJ...",
    "refresh_token": "eyJ..."
  }
}
```

### `POST /auth/refresh`
**Request:**
```json
{
  "refresh_token": "eyJ..."
}
```

**Response:** `200 OK` — new `access_token` and `refresh_token`.

---

## Dashboard Endpoints

### `GET /dashboard/cost-over-time`
Time-series cost data for charts.

**Query Parameters:**
| Param | Type | Required | Default | Description |
|---|---|---|---|---|
| `range` | `string` | No | `30d` | Time range: `1d`, `7d`, `30d`, `90d`, `custom` |
| `start_date` | `ISO 8601` | No | — | Required when `range=custom` |
| `end_date` | `ISO 8601` | No | — | Required when `range=custom` |
| `team_id` | `UUID` | No | — | Filter by team |
| `project_id` | `UUID` | No | — | Filter by project |
| `provider` | `string` | No | — | Filter by provider name |
| `model` | `string` | No | — | Filter by model |
| `granularity` | `string` | No | `day` | `hour`, `day`, `week`, `month` |

**Response:** `200 OK`
```json
{
  "data": {
    "series": [
      {
        "date": "2026-07-01",
        "total_cost": 45.23,
        "request_count": 12500,
        "breakdown": {
          "openai": { "gpt-4": 30.10, "gpt-3.5-turbo": 5.13 },
          "anthropic": { "claude-3-opus": 10.00 }
        }
      }
    ],
    "totals": {
      "total_cost": 1250.67,
      "total_requests": 350000,
      "avg_cost_per_day": 41.69
    }
  }
}
```

---

### `GET /dashboard/cost-breakdown`
Cost breakdown by a specified dimension.

**Query Parameters:**
| Param | Type | Required | Default | Description |
|---|---|---|---|---|
| `dimension` | `string` | Yes | — | `team`, `provider`, `model`, `project`, `endpoint` |
| `range` | `string` | No | `30d` | Time range |
| `team_id` | `UUID` | No | — | Filter by team |

**Response:** `200 OK`
```json
{
  "data": {
    "dimension": "team",
    "items": [
      { "id": "...", "name": "ML Team", "total_cost": 520.30, "request_count": 150000, "pct_of_total": 41.5 },
      { "id": "...", "name": "Product Team", "total_cost": 380.10, "request_count": 120000, "pct_of_total": 30.4 },
      { "id": "...", "name": "Data Team", "total_cost": 350.27, "request_count": 80000, "pct_of_total": 28.1 }
    ]
  }
}
```

---

### `GET /dashboard/budget-status`
Current budget utilization per team.

**Response:** `200 OK`
```json
{
  "data": {
    "budgets": [
      {
        "team_id": "...",
        "team_name": "ML Team",
        "month": "2026-07",
        "budget_amount": 1000.00,
        "spent": 520.30,
        "remaining": 479.70,
        "utilization_pct": 52.03,
        "projected_spend": 780.45,
        "days_remaining": 9,
        "status": "on_track"
      }
    ]
  }
}
```

---

## Team Endpoints

### `GET /teams`
List all teams in the org.

### `POST /teams`
Create a new team. **Requires:** `org_admin`.

**Request:**
```json
{
  "name": "ML Team",
  "slug": "ml-team"
}
```

### `GET /teams/:id`
Get team details including projects and members.

### `PUT /teams/:id`
Update team. **Requires:** `org_admin`.

### `DELETE /teams/:id`
Delete team. **Requires:** `org_admin`. Fails if team has active API keys.

---

## Project Endpoints

### `GET /teams/:team_id/projects`
List projects for a team.

### `POST /teams/:team_id/projects`
Create a project. **Requires:** `team_lead` or `org_admin`.

---

## API Key Endpoints

### `GET /teams/:team_id/api-keys`
List API keys for a team (shows prefix + metadata, never the full key).

### `POST /teams/:team_id/api-keys`
Issue a new API key. **Requires:** `team_lead` or `org_admin`.

**Request:**
```json
{
  "label": "Production key for chatbot",
  "project_id": "..." 
}
```

**Response:** `201 Created`
```json
{
  "data": {
    "id": "...",
    "key": "cw_a1b2c3d4_full_key_shown_only_once",
    "key_prefix": "cw_a1b2c3d4",
    "label": "Production key for chatbot",
    "team_id": "...",
    "project_id": "..."
  }
}
```

> [!WARNING]
> The full key is returned **only on creation**. It cannot be retrieved again — the server stores only the hash.

### `DELETE /teams/:team_id/api-keys/:id`
Revoke an API key. **Requires:** `team_lead` or `org_admin`.

---

## Budget Endpoints

### `POST /budgets`
Set or update a monthly budget. **Requires:** `team_lead` (own team) or `org_admin`.

**Request:**
```json
{
  "team_id": "...",
  "month": "2026-07",
  "amount": 1000.00,
  "alert_threshold_pct": 80
}
```

### `GET /budgets?team_id=...`
Get budget for a team/month.

---

## Alert Endpoints

### `GET /alerts`
List recent alerts.

**Query Parameters:**
| Param | Type | Required | Default | Description |
|---|---|---|---|---|
| `status` | `string` | No | — | `open`, `acknowledged`, `resolved` |
| `team_id` | `UUID` | No | — | Filter by team |
| `type` | `string` | No | — | `anomaly`, `budget_warning`, `budget_exceeded` |
| `limit` | `integer` | No | `50` | |

### `POST /alerts/:id/acknowledge`
Mark an alert as acknowledged. **Requires:** `team_lead` or `org_admin`.

### `POST /alerts/:id/resolve`
Mark an alert as resolved. **Requires:** `team_lead` or `org_admin`.

---

## Pricing Endpoints (Admin)

### `GET /pricing-rules`
List all pricing rules. Filterable by `provider` and `model`.

### `POST /pricing-rules`
Create a new pricing rule. **Requires:** `org_admin`.

**Request:**
```json
{
  "provider_id": "...",
  "model": "gpt-4",
  "unit_type": "token",
  "input_price_per_unit": 0.00003,
  "output_price_per_unit": 0.00006,
  "effective_from": "2026-07-01"
}
```

### `PUT /pricing-rules/:id`
Update a pricing rule (typically to set `effective_to` and create a new version).

---

## Proxy Endpoint

### `POST /proxy/:provider/*`
Reverse proxy for provider API calls. Not part of the dashboard API — this is the data ingestion surface.

**Headers:**
```
X-CostWatcher-Key: cw_a1b2c3d4_full_key
Content-Type: application/json
```

**Behavior:**
1. Validates the CostWatcher key
2. Resolves team/project from the key
3. Swaps in the real provider API key
4. Forwards request to the provider
5. Returns the provider's response to the client
6. Asynchronously logs the usage event

**Example:**
```bash
curl -X POST http://localhost:3000/proxy/openai/v1/chat/completions \
  -H "X-CostWatcher-Key: cw_a1b2c3d4_full_key" \
  -H "Content-Type: application/json" \
  -d '{"model": "gpt-4", "messages": [{"role": "user", "content": "Hello"}]}'
```

---

## Error Codes

| Code | HTTP Status | Description |
|---|---|---|
| `UNAUTHORIZED` | 401 | Missing or invalid auth token |
| `FORBIDDEN` | 403 | Insufficient role/permissions |
| `NOT_FOUND` | 404 | Resource not found |
| `VALIDATION_ERROR` | 400 | Invalid request parameters |
| `CONFLICT` | 409 | Duplicate resource (e.g., duplicate slug) |
| `RATE_LIMITED` | 429 | Too many requests |
| `INTERNAL_ERROR` | 500 | Unexpected server error |
| `INVALID_API_KEY` | 401 | CostWatcher API key is invalid or revoked (proxy) |
| `PROVIDER_ERROR` | 502 | Upstream provider returned an error |
