# CostWatcher Trust & Security Overview

This document describes CostWatcher's verifiable security and data-handling architecture for both **Self-Hosted** and **Cloud** deployments.

---

## 1. Encryption & Secrets Management

- **Upstream Provider API Keys (`provider_keys.encrypted_key`):** Encrypted at rest using **AES-256-GCM** with random 96-bit IVs and authenticated GCM tags. Cached in Redis strictly as ciphertext (never plaintext). Supports zero-downtime key rotation via `ENCRYPTION_KEY_PREVIOUS` and transactional re-encryption (`npm run key:rotate`).
- **Team Proxy API Keys (`api_keys.key_hash`):** Stored exclusively as **SHA-256** hashes; the raw `cw_...` secret is displayed once on creation and never persisted in plaintext.
- **Passwords & Sessions:** Passwords are hashed with `bcrypt`. Sessions use short-lived in-memory JWT access tokens paired with rotating `httpOnly`, `SameSite=Lax`, `Secure` (in production) refresh cookies (`cw_refresh`) with reuse/replay detection.
- **Outbound Webhooks:** Signed with **HMAC-SHA256** (`X-CostWatcher-Timestamp` and `X-CostWatcher-Signature`) to prevent spoofing and replay attacks.

## 2. Prompt & Response Data Handling

- **Zero Prompt Storage by Default:** CostWatcher logs **usage metadata only** (provider, model, endpoint, token counts, cached/reasoning token counts, cost, status code, latency, end-user ID, and custom tags). Prompt and completion payloads are **not stored in PostgreSQL**.
- **Opt-In Exact-Match Caching:** Only when a team explicitly enables Exact-Match Prompt Caching are JSON responses temporarily cached in Redis under an org-namespaced key (`org:<orgId>:cache:llm:<sha256>`) for the team's configured TTL.

## 3. Multi-Tenant Isolation

- **Database Scoping:** Every operational resource (`teams`, `projects`, `users`, `api_keys`, `provider_keys`, `usage_events`, `budgets`, `alerts`, `policies`, `notification_channels`, `audit_logs`, `subscriptions`, and org `pricing_rules` overrides) is partitioned by `org_id` with RBAC enforcement (`org_owner`, `org_admin`, `team_lead`, `team_member`).
- **Cloud Safety Controls:** In `DEPLOYMENT_MODE=cloud`, private/loopback upstream URLs are blocked by SSRF validation (`ALLOW_PRIVATE_PROVIDER_URLS=false`), global env Slack fallbacks are disabled, email verification is enforced before issuing proxy keys or outbound webhooks, and per-organization RPM limits protect against noisy neighbors.

## 4. Data Portability & Deletion (GDPR / CCPA)

- **Export:** Organization owners can download a full JSON archive of organization metadata, teams, projects, budgets, alerts, cost rollups, and audit logs (excluding secrets and password hashes) at any time via **Settings → General → Export Organization Data** (`GET /api/v1/org/export`).
- **Deletion:** Organization owners can permanently delete their organization and cascade-purge all associated teams, API keys, encrypted provider keys, budgets, alerts, users, and usage data via **Settings → General → Delete Organization** (`DELETE /api/v1/org`).

## 5. Vulnerability Disclosure & Legal Links

- **Vulnerability Reports:** See [SECURITY.md](../SECURITY.md).
- **Legal Documents (for Hosted Cloud operators):** Populate links to your published Terms of Service, Privacy Policy, Subprocessor List, and Data Processing Agreement (DPA) prior to general availability.
