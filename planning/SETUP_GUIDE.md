# CostWatcher — Environment & Setup Guide

> **Purpose:** Step-by-step guide to set up the CostWatcher development environment from a fresh clone.

---

## Prerequisites

| Tool | Minimum Version | Purpose |
|---|---|---|
| **Node.js** | ≥22.13.0 | Runtime for backend + frontend |
| **npm** | ≥10 | Package management |
| **Docker** | ≥24 | Containerized Postgres + Redis |
| **Docker Compose** | ≥2.20 | Multi-container orchestration |
| **Git** | ≥2.40 | Version control |

> [!IMPORTANT]
> Astryx CLI (`@astryxdesign/cli`) requires **Node.js ≥22.13.0**. Use `nvm use 24` or equivalent to switch.

---

## Quick Start

```bash
# 1. Clone the repository
git clone <repo-url>
cd costwatcher

# 2. Switch to correct Node version
nvm use 24       # or nvm install 24 if not installed

# 3. Install dependencies
npm install

# 4. Copy environment template
cp .env.example .env

# 5. Start infrastructure (Postgres + Redis)
docker compose up -d

# 6. Run database migrations
npm run db:migrate

# 7. Seed demo data
npm run db:seed

# 8. Start development servers
npm run dev       # Starts backend + frontend concurrently
```

---

## Environment Variables

Create a `.env` file from `.env.example`. All variables:

### Database
| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `postgresql://costwatcher:costwatcher@localhost:5432/costwatcher` | Postgres connection string |
| `DATABASE_POOL_SIZE` | `10` | Max DB connections |

### Server
| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Backend API port |
| `NODE_ENV` | `development` | `development` / `production` |
| `LOG_LEVEL` | `debug` | `debug` / `info` / `warn` / `error` |

### Authentication
| Variable | Default | Description |
|---|---|---|
| `JWT_SECRET` | — | **Required.** Secret for signing JWTs |
| `JWT_ACCESS_EXPIRY` | `15m` | Access token lifetime |
| `JWT_REFRESH_EXPIRY` | `7d` | Refresh token lifetime |

### Provider Keys
| Variable | Default | Description |
|---|---|---|
| `OPENAI_API_KEY` | — | Real OpenAI key (used by proxy to forward requests) |
| `ANTHROPIC_API_KEY` | — | Real Anthropic key |

### Alerting
| Variable | Default | Description |
|---|---|---|
| `SLACK_WEBHOOK_URL` | — | Slack incoming webhook for alerts |
| `SMTP_HOST` | — | SMTP server for email alerts |
| `SMTP_PORT` | `587` | |
| `SMTP_USER` | — | |
| `SMTP_PASS` | — | |
| `ALERT_FROM_EMAIL` | `alerts@costwatcher.local` | |

### Anomaly Detection
| Variable | Default | Description |
|---|---|---|
| `ANOMALY_CHECK_INTERVAL_MIN` | `15` | How often the detector runs (minutes) |
| `ANOMALY_THRESHOLD` | `2.0` | Z-score threshold for anomaly flagging |
| `ANOMALY_MIN_SAMPLES` | `7` | Minimum data points before detection activates |

### Redis (optional queue)
| Variable | Default | Description |
|---|---|---|
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string |

### Frontend
| Variable | Default | Description |
|---|---|---|
| `VITE_API_URL` | `http://localhost:3000/api/v1` | Backend API URL for the frontend |

---

## Docker Compose Services

```yaml
services:
  postgres:
    image: postgres:16-alpine
    ports: ["5432:5432"]
    environment:
      POSTGRES_USER: costwatcher
      POSTGRES_PASSWORD: costwatcher
      POSTGRES_DB: costwatcher
    volumes:
      - pgdata:/var/lib/postgresql/data

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]

volumes:
  pgdata:
```

---

## NPM Scripts Reference

| Script | Description |
|---|---|
| `npm run dev` | Start backend + frontend in development mode |
| `npm run dev:server` | Start only the backend |
| `npm run dev:web` | Start only the frontend |
| `npm run build` | Build all packages for production |
| `npm run test` | Run all tests |
| `npm run test:unit` | Run unit tests only |
| `npm run test:integration` | Run integration tests (requires running DB) |
| `npm run lint` | Run ESLint across all packages |
| `npm run typecheck` | Run TypeScript compiler checks |
| `npm run db:migrate` | Run pending database migrations |
| `npm run db:migrate:create <name>` | Create a new migration file |
| `npm run db:seed` | Seed the database with demo data |
| `npm run db:reset` | Drop all tables and re-run migrations + seed |

---

## Troubleshooting

### "astryx requires Node.js >=22.13.0"
Switch to Node 24 using nvm:
```bash
nvm install 24
nvm use 24
```

### "ECONNREFUSED" on database connection
Make sure Docker containers are running:
```bash
docker compose up -d
docker compose ps    # Should show postgres as "Up"
```

### Port 3000 already in use
```bash
# Find and kill the process using port 3000
# Windows:
netstat -ano | findstr :3000
taskkill /PID <pid> /F

# Or change the port in .env:
PORT=3001
```

### Migrations fail with "relation already exists"
Reset the database:
```bash
npm run db:reset
```
