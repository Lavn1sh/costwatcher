# Contributing to CostWatcher

Thank you for contributing to CostWatcher!

## Local Development Setup

1. Ensure Node.js 24+ and Docker are installed.
2. Install dependencies from the repo root:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and start PostgreSQL & Redis:
   ```bash
   cp .env.example .env
   docker compose up -d
   ```
4. Run database migrations and optionally seed the Acme Corp demo org:
   ```bash
   npm run db:migrate --workspace=@costwatcher/server
   npm run db:seed:demo --workspace=@costwatcher/server
   ```
5. Start the API/proxy server and Vite web frontend:
   ```bash
   npm run dev
   ```

## Before Opening a Pull Request

Run all checks locally from the repository root:

```bash
npm run build
npm run lint --workspace=web
npm test
```

## Guidelines

- Keep multi-tenant isolation airtight: every query must scope by `org_id` (and team membership for non-admin roles).
- Never log plaintext provider API keys, CostWatcher team keys, or refresh tokens.
- Add database schema changes as forward + backward migrations via `npm run db:migrate:create --workspace=@costwatcher/server -- <name>`.
- Include unit tests under `packages/server/tests/unit/` for new backend services or security rules.
