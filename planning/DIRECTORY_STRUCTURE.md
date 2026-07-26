# CostWatcher — Directory Structure

> **Purpose:** Canonical reference for the project's file and folder layout. Follow this structure when creating new files.

---

## Monorepo Layout

```
costwatcher/
├── planning/
│   ├── DATABASE_SCHEMA.md              # Database schema reference
│   ├── DIRECTORY_STRUCTURE.md          # This file
│   ├── API_REFERENCE.md                # REST API endpoint reference
│   ├── PRD.md                          # Product requirements document
│   ├── ARCHITECTURE.md                 # System architecture document
│   ├── MILESTONES.md                   # Incremental milestone plan
|   ├── AGENT.md                        # Agent instructions
|   |── SETUP.md                        # Project setup instructions
|   |── TECH_DECISIONS.md               # Technical decisions
│
├── docker-compose.yml              # Local dev environment
├── .env.example                    # Environment variable template
├── package.json                    # Root workspace config
├── packages/
│   ├── server/                     # Backend (Node/TypeScript)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── index.ts            # Entry point — bootstraps all services
│   │   │   ├── config/
│   │   │   │   ├── index.ts        # Config loader (env vars, defaults)
│   │   │   │   └── database.ts     # Database connection config
│   │   │   │
│   │   │   ├── db/
│   │   │   │   ├── migrations/     # Numbered migration files
│   │   │   │   ├── seeds/          # Seed scripts (demo data)
│   │   │   │   └── client.ts       # Postgres client setup (pg or Prisma)
│   │   │   │
│   │   │   ├── proxy/
│   │   │   │   ├── proxyService.ts         # Core reverse proxy logic
│   │   │   │   ├── providers/
│   │   │   │   │   ├── providerRegistry.ts # Provider config registry
│   │   │   │   │   ├── openai.ts           # OpenAI-specific parsing
│   │   │   │   │   └── anthropic.ts        # Anthropic-specific parsing
│   │   │   │   └── keyResolver.ts          # API key → team/project lookup (cached)
│   │   │   │
│   │   │   ├── ingestion/
│   │   │   │   ├── ingestionService.ts     # Event enrichment + persistence
│   │   │   │   ├── costCalculator.ts       # Cost computation logic
│   │   │   │   └── rollupUpdater.ts        # Incremental rollup table updates
│   │   │   │
│   │   │   ├── pricing/
│   │   │   │   ├── pricingService.ts       # Pricing rule lookups
│   │   │   │   └── pricingRoutes.ts        # Admin API for pricing CRUD
│   │   │   │
│   │   │   ├── anomaly/
│   │   │   │   ├── anomalyDetector.ts      # Scheduled anomaly detection job
│   │   │   │   └── thresholdConfig.ts      # Detection thresholds & config
│   │   │   │
│   │   │   ├── alerting/
│   │   │   │   ├── alertingService.ts      # Alert dispatch (Slack/email)
│   │   │   │   ├── slackAdapter.ts         # Slack webhook integration
│   │   │   │   └── emailAdapter.ts         # SMTP/SendGrid integration
│   │   │   │
│   │   │   ├── auth/
│   │   │   │   ├── authService.ts          # Registration, login, JWT
│   │   │   │   ├── authMiddleware.ts       # JWT validation middleware
│   │   │   │   ├── roleGuard.ts            # Role-based access control
│   │   │   │   └── authRoutes.ts           # Auth endpoints
│   │   │   │
│   │   │   ├── api/
│   │   │   │   ├── dashboardRoutes.ts      # Dashboard data endpoints
│   │   │   │   ├── teamRoutes.ts           # Team management endpoints
│   │   │   │   ├── projectRoutes.ts        # Project management endpoints
│   │   │   │   ├── apiKeyRoutes.ts         # API key management endpoints
│   │   │   │   ├── budgetRoutes.ts         # Budget management endpoints
│   │   │   │   ├── alertRoutes.ts          # Alert feed & actions
│   │   │   │   └── middleware/
│   │   │   │       ├── errorHandler.ts     # Global error handler
│   │   │   │       ├── requestLogger.ts    # Request logging
│   │   │   │       └── orgScope.ts         # Org-scoping middleware
│   │   │   │
│   │   │   └── shared/
│   │   │       ├── types.ts                # Shared TypeScript types
│   │   │       ├── errors.ts               # Custom error classes
│   │   │       └── utils.ts                # Utility functions
│   │   │
│   │   └── tests/
│   │       ├── unit/
│   │       │   ├── costCalculator.test.ts
│   │       │   ├── pricingService.test.ts
│   │       │   └── anomalyDetector.test.ts
│   │       └── integration/
│   │           ├── proxy.test.ts
│   │           ├── ingestion.test.ts
│   │           └── dashboardApi.test.ts
│   │
│   └── web/                        # Frontend (React + Vite + Astryx)
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts
│       ├── index.html
│       ├── public/
│       │   └── favicon.svg
│       ├── src/
│       │   ├── main.tsx            # React entry point
│       │   ├── App.tsx             # Root component, routing
│       │   ├── index.css           # Global styles + Astryx theme imports
│       │   │
│       │   ├── components/
│       │   │   ├── layout/
│       │   │   │   ├── AppShell.tsx         # Main layout: sidebar + content
│       │   │   │   ├── Sidebar.tsx          # Navigation sidebar
│       │   │   │   └── TopBar.tsx           # Top bar with org/team selector
│       │   │   │
│       │   │   ├── dashboard/
│       │   │   │   ├── KPICard.tsx          # Key metric card
│       │   │   │   ├── CostTimeSeriesChart.tsx  # Cost over time (line/area)
│       │   │   │   ├── CostBreakdownChart.tsx   # Breakdown by dimension
│       │   │   │   ├── TopSpendersTable.tsx      # Top spending teams/projects
│       │   │   │   └── BudgetBurndown.tsx        # Budget burn-down gauge
│       │   │   │
│       │   │   ├── alerts/
│       │   │   │   ├── AlertFeed.tsx        # Alert list
│       │   │   │   ├── AlertDetail.tsx      # Single alert detail
│       │   │   │   └── AnomalyChart.tsx     # Anomaly visualization
│       │   │   │
│       │   │   └── settings/
│       │   │       ├── TeamManager.tsx      # Team CRUD
│       │   │       ├── APIKeyManager.tsx    # API key management
│       │   │       ├── BudgetEditor.tsx     # Budget configuration
│       │   │       └── PricingRuleEditor.tsx # Pricing rule management
│       │   │
│       │   ├── pages/
│       │   │   ├── OverviewPage.tsx         # Main dashboard view
│       │   │   ├── TeamDetailPage.tsx       # Per-team drill-down
│       │   │   ├── AlertsPage.tsx           # Alert feed page
│       │   │   ├── SettingsPage.tsx         # Settings/admin page
│       │   │   ├── LoginPage.tsx            # Authentication
│       │   │   └── SignupPage.tsx           # Registration
│       │   │
│       │   ├── hooks/
│       │   │   ├── useAuth.ts              # Auth context hook
│       │   │   ├── useDashboard.ts         # Dashboard data fetching
│       │   │   ├── useAlerts.ts            # Alert data fetching
│       │   │   └── useTeams.ts             # Team data fetching
│       │   │
│       │   ├── services/
│       │   │   ├── api.ts                  # Axios/fetch client with auth headers
│       │   │   ├── dashboardService.ts     # Dashboard API calls
│       │   │   └── authService.ts          # Auth API calls
│       │   │
│       │   ├── store/
│       │   │   ├── authStore.ts            # Auth state (Zustand)
│       │   │   └── filterStore.ts          # Dashboard filter state
│       │   │
│       │   └── utils/
│       │       ├── formatters.ts           # Currency, date, number formatters
│       │       └── constants.ts            # App-wide constants
│       │
│       └── tests/
│           └── components/
│               └── KPICard.test.tsx
│
└── docs/
    ├── erd.png                     # Database ERD diagram
    └── api-spec.yaml               # OpenAPI specification
```

---

## Naming Conventions

| Element | Convention | Example |
|---|---|---|
| Directories | `camelCase` | `dashboardRoutes`, `costCalculator` |
| TypeScript files | `camelCase.ts` | `pricingService.ts` |
| React components | `PascalCase.tsx` | `KPICard.tsx` |
| Test files | `*.test.ts` / `*.test.tsx` | `costCalculator.test.ts` |
| Migration files | `NNN_description.ts` | `001_initial_schema.ts` |
| Environment variables | `UPPER_SNAKE_CASE` | `DATABASE_URL` |

---

## Key Principles

1. **Co-location:** Tests live alongside the code they test (in `tests/` at the package level)
2. **Feature-based grouping:** Server code is grouped by domain feature (`proxy/`, `ingestion/`, `anomaly/`), not by technical layer (`controllers/`, `services/`, `models/`)
3. **Shared types:** Cross-cutting TypeScript types live in `shared/types.ts`
4. **No circular dependencies:** Feature modules depend on `shared/` and `db/`, but not on each other directly
