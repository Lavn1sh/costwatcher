# CostWatcher 💰👀

**CostWatcher** is a lightweight, self-hosted proxy and dashboard for attributing and monitoring third-party API usage (OpenAI, Anthropic, Gemini, etc.) by team and project. It is built from the ground up with a strict **multi-tenant architecture**, ensuring complete data isolation between different organizations and teams.

Stop flying blind with your AI API costs. CostWatcher sits between your application and your AI providers, giving you real-time visibility, strict budget enforcement, anomaly detection, and granular Role-Based Access Control (RBAC).

---

## 🖼️ Dashboard
<img width="1857" height="938" alt="costwatcher-dashboard" src="https://github.com/user-attachments/assets/2431603c-804a-4062-9231-43f825ccc605" />


## 🏗️ Architecture

```mermaid
graph TD
    subgraph Clients
        App[Your Application]
    end

    subgraph CostWatcher
        Proxy[CostWatcher Proxy\nNode.js/Express]
        Job[Background Jobs\nNode-Cron]
        Web[Dashboard\nReact/Vite/Astryx]
        DB[(PostgreSQL)]
        Cache[(Redis)]
    end

    subgraph Providers
        OpenAI[OpenAI]
        Anthropic[Anthropic]
        Gemini[Google Gemini]
    end

    App -- "1. API Request\n(Bearer <TeamKey>)" --> Proxy
    Proxy -- "2. Check Cache/DB\nValidate Key & Budget" --> Cache
    Proxy -- "3. Forward Request" --> Providers
    Providers -- "4. Streaming/JSON Response" --> Proxy
    Proxy -- "5. Log Usage async" --> DB
    Proxy -- "6. Return Response" --> App
    
    Job -- "Hourly Anomaly & Budget Scans" --> DB
    Job -- "Slack/Email Alerts" --> DB
    
    Web -- "Fetch Metrics & Alerts" --> DB
```

## ✨ Features

- **Multi-Tenant Architecture 🏢:** Fully supports multiple independent organizations on a single instance.
- **Strict Role-Based Access Control 🔒:** Isolate data down to the team level. Org Admins can see everything; Team Leads can manage their team's budget; Team Members only see their team's metrics and keys.
- **Universal LLM Proxy:** Drop-in replacement for OpenAI/Anthropic SDK base URLs.
- **Real-Time Dashboards:** Built with React, Recharts, and Astryx Design.
- **Budget Monitoring:** Set monthly budgets per team and get alerted when thresholds (80%, 100%) are crossed.
- **Anomaly Detection:** Statistical analysis (Z-score based) detects unexpected spend spikes within 15-minute tumbling windows.
- **CSV Exports:** Download granular cost reports instantly.

---

## 📚 Documentation

Detailed documentation is available in the `docs/` folder:
- [API Reference Guide](./docs/API_REFERENCE.md) - How to configure your OpenAI/Anthropic SDKs to route through CostWatcher.
- [Deployment Guide](./docs/DEPLOYMENT.md) - Step-by-step instructions for deploying to self-hosted environments or Render's Free Tier.

---

## 🚀 Quick Start (Development)

1. Clone the repository
2. Switch to Node 24: `nvm use 24`
3. Install dependencies: `npm install`
4. Copy environment configuration: `cp .env.example .env`
5. Start the infrastructure (Postgres & Redis): `docker compose up -d`
6. Run database migrations: `npm run db:migrate --workspace=@costwatcher/server`
7. Start the development servers: `npm run dev`

### Demoing the App
To populate a complete multi-team, multi-role **Acme Corp** demo organization (8 users across `org_owner`, `org_admin`, `team_lead`, and `team_member` roles, 4 teams, scoped proxy keys, budgets, policies, 30 days of multi-provider telemetry, and live anomaly/budget alerts):
```bash
npm run db:seed:demo --workspace=@costwatcher/server
```
All demo accounts use password `password123` (e.g., `owner@acme.com`, `admin@acme.com`, `eng.lead@acme.com`, `product.lead@acme.com`, `alice@acme.com`, `claire@acme.com`). The script prints the full role matrix and team proxy keys when finished. Log in at `http://localhost:5173` to explore!

---

## 🚢 Production Deployment

CostWatcher is built to be easily deployed via Docker Compose.

1. Ensure your `.env` is configured with production secrets.
2. Build and start the unified container:
```bash
docker compose -f docker-compose.prod.yml up --build -d
```
In production, the React frontend is statically built and served directly by the Express backend, eliminating CORS issues and the need for a separate Nginx container.

---

## 📁 Repository Structure

CostWatcher is a monorepo using NPM Workspaces:
- `packages/server/`: Node.js, Express, PostgreSQL, Redis, node-cron.
- `packages/web/`: React 18, Vite, Astryx Design System, Recharts.
- `packages/core/`: Shared TS interfaces and utilities (stretch).
