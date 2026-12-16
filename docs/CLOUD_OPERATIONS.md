# CostWatcher Cloud SRE & Operations Runbook

This runbook covers deploying and operating CostWatcher as a **hosted multi-tenant Cloud SaaS** (`DEPLOYMENT_MODE=cloud`). For single-company self-hosting, see [DEPLOYMENT.md](./DEPLOYMENT.md).

---

## 1. Recommended 3-Tier Cloud Topology

Split CostWatcher into three independent failure domains using `docker-compose.cloud.yml` (or Kubernetes/ECS/Fly.io/Render equivalents):

| Tier | Domain | `SERVICE_ROLE` | Scaling | Notes |
|---|---|---|---|---|
| **Dashboard & API** | `app.costwatcher.dev` | `api` | 2+ replicas | Serves React SPA + `/api/v1/*`, `RUN_WORKERS=false`, `RUN_CRON_JOBS=false`. Routes heavy analytics queries to `DATABASE_READ_URL`. |
| **LLM Proxy Gateway** | `proxy.costwatcher.dev` | `proxy` | Auto-scale on CPU/RPS | Dedicated low-latency `/proxy/*` gateway. Isolated from dashboard spikes; build web bundle with `VITE_PROXY_URL=https://proxy.costwatcher.dev`. |
| **Background Worker** | *(internal, no ingress)* | N/A (`dist/worker.js`) | 2+ replicas | Consumes BullMQ `ingestion` queue (`INGESTION_WORKER_CONCURRENCY`) and runs all 7 cron jobs guarded by Redis distributed locks (`cw:lock:*`). |

See [docker-compose.cloud.yml](../docker-compose.cloud.yml) and [Caddyfile.cloud.example](../Caddyfile.cloud.example) for a reference setup.

---

## 2. Zero-Downtime `ENCRYPTION_KEY` Rotation (Multi-Replica / KMS)

CostWatcher supports dual-key decryption (`ENCRYPTION_KEY` + `ENCRYPTION_KEY_PREVIOUS`) and versioned `v2:<keyId>:...` ciphertext so you can rotate encryption keys across live replicas with **zero failed proxy requests**:

1. Generate a new 32-byte key (or KMS data key) and assign a new `ENCRYPTION_KEY_ID` (e.g. `kms-2026-q4`).
2. Roll out all `api`, `proxy`, and `worker` replicas with:
   - `ENCRYPTION_KEY=<new-key>`
   - `ENCRYPTION_KEY_ID=kms-2026-q4`
   - `ENCRYPTION_KEY_PREVIOUS=<old-key>`
   *(New writes encrypt with `<new-key>`; existing rows continue decrypting seamlessly via `ENCRYPTION_KEY_PREVIOUS`.)*
3. Run the atomic re-encryption CLI once:
   ```bash
   OLD_ENCRYPTION_KEY="<old-key>" NEW_ENCRYPTION_KEY="<new-key>" \
     npm run key:rotate:prod --workspace=@costwatcher/server
   ```
4. Invalidate cached provider ciphertexts or wait 5 minutes for the Redis TTL, then remove `ENCRYPTION_KEY_PREVIOUS` on the next rollout.

---

## 3. Backups, PITR & Restore Drills

- **Primary PostgreSQL:** Enable managed Point-in-Time Recovery (PITR) with WAL archiving (at least 14–30 day retention) plus encrypted daily snapshots.
- **Quarterly Restore Drill:** Restore the latest PITR snapshot into an isolated staging DB, run `GET /ready` + `npm run canary:prod`, verify `provider_keys` decryption, and record restore duration (RTO/RPO).
- **Redis:** Run with AOF persistence (`--appendonly yes`) or managed HA replication. Note that Redis caches (`proxy:*`, `org:*:cache:llm:*`) are safe to lose/repopulate, while BullMQ ingestion jobs in flight benefit from AOF.

---

## 4. Synthetic Monitoring & Telemetry

- **Synthetic Canary (every 1 minute):** Run `npm run canary:prod --workspace=@costwatcher/server` with `CANARY_API_URL`, `CANARY_PROXY_URL`, and `METRICS_TOKEN` from a scheduled runner (GitHub Actions / K8s CronJob / uptime monitor). Verifies `/health`, `/ready` (Postgres + Redis), `/metrics`, and `/proxy` auth guardrail latency.
- **Prometheus Scraping:** Scrape `/metrics` on both `api` and `proxy` tiers with `Authorization: Bearer $METRICS_TOKEN`. Alert on:
  - `costwatcher_proxy_requests_total{status_class="5xx"}` rate spikes
  - `costwatcher_proxy_latency_ms_bucket` p95 regression
  - `costwatcher_ingestion_queue_jobs{state="failed"} > 0` or `waiting` backlog growth
- **Structured Logs:** All HTTP and lifecycle events emit JSON via `pino` for direct ingestion into Datadog, Grafana Loki, or BetterStack.

---

## 5. Pre-Launch Cloud Security & SOC 2 Type I Readiness Checklist

- [ ] Provision managed PostgreSQL (TLS required, private VPC subnet, PITR enabled) + read replica (`DATABASE_READ_URL`)
- [ ] Provision managed Redis (TLS + auth enabled, AOF persistence)
- [ ] Configure Cloudflare Turnstile (`TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`) and transactional SMTP with SPF/DKIM/DMARC
- [ ] Configure Stripe live keys + webhook endpoint (`https://app.costwatcher.dev/api/v1/billing/webhook`)
- [ ] Set `DEPLOYMENT_MODE=cloud`, `SIGNUP_MODE=open`, `REQUIRE_EMAIL_VERIFICATION=true`, `ALLOW_PRIVATE_PROVIDER_URLS=false`, `AUTO_MIGRATE=false`
- [ ] Publish final legal documents (Terms of Service, Privacy Policy, DPA) reviewed by counsel
- [ ] Enable automated dependency scanning (Dependabot/Snyk), branch protection on `main`, and quarterly access/key-rotation audits
