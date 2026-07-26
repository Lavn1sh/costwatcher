# CostWatcher — Product Requirements Document

## 1. Problem Statement

Teams that integrate third-party, usage-billed APIs (LLM providers like OpenAI/Anthropic, communication APIs like Twilio, cloud services like AWS) typically have no visibility into **which team, project, or feature is driving their bill** until the monthly invoice arrives. There is no lightweight, self-hosted way to:

- Attribute usage/cost to a specific team, project, or API key in real time
- Get alerted *before* a cost spike becomes a budget-breaking surprise
- Compare cost efficiency across teams, models, or endpoints

CostWatcher solves this by sitting between an organization's applications and the third-party APIs they call, tracking every request, computing its real dollar cost, and surfacing that data through a dashboard with alerting.

## 2. Goals

- Give engineering/finance teams real-time, per-team/per-project cost visibility across third-party APIs
- Detect and alert on abnormal spend before it becomes a billing surprise
- Support multiple providers (start with 1-2, architected to add more)
- Be self-hostable and provider-agnostic — not locked to a single API type

## 3. Non-Goals (explicitly out of scope)

- Not a rate limiter or request-blocking gateway (v1) — observability first, enforcement is a stretch goal
- Not a replacement for provider-native billing dashboards — we complement them with attribution they don't offer
- Not built for infrastructure/cloud-resource cost (e.g., EC2, Kubernetes) — that's a different, well-served problem (see OpenCost, Koku). CostWatcher is scoped to **API call-level cost**, not infrastructure cost.
- Not aiming for enterprise-scale multi-cloud FinOps (v1) — this is a focused, single-org tool

## 4. Target User / Persona

**Primary persona: Priya, a backend/platform engineer at a 20-50 person startup.**
Her company uses OpenAI and Twilio APIs across three product teams. Right now, nobody knows which team is spending what until finance flags a surprise invoice. She wants a dashboard she can stand up in an afternoon that gives every team lead visibility into their own spend, with an automatic Slack ping if something spikes.

## 5. Core User Stories

1. As a **team lead**, I want to see my team's API spend today vs. the trailing 7-day average, so I can catch problems early.
2. As a **platform engineer**, I want to register my org's teams/projects and issue scoped API keys, so usage is automatically attributed to the right owner.
3. As an **engineering manager**, I want a breakdown of cost by provider, model, and endpoint, so I can identify optimization opportunities (e.g., "we're overusing GPT-4 where GPT-3.5 would do").
4. As a **team lead**, I want to set a monthly budget for my team and get alerted at 80%/100% thresholds, so I'm never surprised by an invoice.
5. As an **on-call engineer**, I want a Slack/email alert the moment an anomaly is detected (not just a dashboard I have to remember to check).
6. As an **admin**, I want to export a CSV/PDF report of cost by team for a given period, so I can hand it to finance.

## 6. MVP Feature Set

| Feature | Included in MVP |
|---|---|
| Ingest usage via reverse proxy (provider-agnostic) | ✅ |
| Cost calculation for OpenAI (and one more provider, e.g. Anthropic or Twilio) | ✅ |
| Org → Team → Project → API Key data model | ✅ |
| Dashboard: cost over time, per team/project, per model/endpoint | ✅ |
| Anomaly detection: rolling average + stddev threshold alerting | ✅ |
| Slack/email webhook alerts | ✅ |
| Budget definition per team (monthly), visual burn-down | ✅ |
| Basic auth (org admin + team member roles) | ✅ |

## 7. Stretch Goals (post-MVP)

- SDK wrapper (in addition to proxy) for languages where proxying is awkward
- Budget enforcement — auto-block/soft-warn calls once a team hits its cap
- Per-user (not just per-team) attribution
- Additional providers (AWS, Twilio, ElevenLabs, etc.)
- Exportable CSV/PDF chargeback reports
- Cost forecasting ("at this rate, you'll hit budget by the 22nd")
- Model/endpoint efficiency recommendations

## 8. Success Metrics (for your own demo/portfolio validation, not a live product)

- Can demo: a simulated team's spend spiking 3x, alert fires within the anomaly-detection window, dashboard visually shows the spike attributed to the correct team/model
- Ingestion adds negligible latency to the proxied request (target: <20ms overhead)
- Dashboard queries (e.g., "cost per team, last 30 days") return in <500ms against a reasonably sized seeded dataset (~1M usage events)

## 9. Key Risks / Open Questions

- **Pricing data staleness**: provider pricing changes over time — need a versioned pricing table with an effective-date field, not hardcoded constants
- **Proxy overhead**: reverse-proxying every API call adds a hop — needs to be lightweight (async, minimal blocking work before forwarding)
- **Multi-tenancy correctness**: API key → team/project attribution must be airtight; a misattributed cost record undermines the entire product's trust
