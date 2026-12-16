export type DeploymentMode = 'self_hosted' | 'cloud';
export type SignupMode = 'open' | 'first_org_only' | 'closed';
export type ServiceRole = 'all' | 'api' | 'proxy';

const VALID_SIGNUP_MODES = new Set<SignupMode>(['open', 'first_org_only', 'closed']);
const VALID_SERVICE_ROLES = new Set<ServiceRole>(['all', 'api', 'proxy']);

function parseOptionalBool(raw?: string): boolean | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'true' || lower === '1') return true;
  if (lower === 'false' || lower === '0') return false;
  return null;
}

/**
 * Returns the active deployment mode (`self_hosted` by default, or `cloud` for hosted multi-tenant SaaS).
 */
export function getDeploymentMode(env: NodeJS.ProcessEnv = process.env): DeploymentMode {
  return env.DEPLOYMENT_MODE?.trim().toLowerCase() === 'cloud' ? 'cloud' : 'self_hosted';
}

/**
 * Resolves the public registration policy:
 * - Explicit `SIGNUP_MODE` (`open` | `first_org_only` | `closed`) always wins.
 * - Otherwise defaults to `open` in `cloud` mode and `first_org_only` in `self_hosted` mode.
 */
export function getSignupMode(env: NodeJS.ProcessEnv = process.env): SignupMode {
  const raw = env.SIGNUP_MODE?.trim().toLowerCase() as SignupMode | undefined;
  if (raw && VALID_SIGNUP_MODES.has(raw)) {
    return raw;
  }
  return getDeploymentMode(env) === 'cloud' ? 'open' : 'first_org_only';
}

/**
 * Global instance-level alert env fallbacks (`SLACK_WEBHOOK_URL`, global SMTP admin email)
 * are only safe in `self_hosted` deployments; disabled in `cloud` to prevent cross-tenant leaks.
 */
export function shouldAllowGlobalAlertFallback(env: NodeJS.ProcessEnv = process.env): boolean {
  return getDeploymentMode(env) === 'self_hosted';
}

/**
 * Controls whether the Express web process runs the BullMQ ingestion worker in-process.
 * Defaults to `true` in `self_hosted` (single-container) and `false` in `cloud` (dedicated worker.ts).
 */
export function shouldRunWorkers(env: NodeJS.ProcessEnv = process.env): boolean {
  const explicit = parseOptionalBool(env.RUN_WORKERS);
  if (explicit !== null) return explicit;
  return getDeploymentMode(env) === 'self_hosted';
}

/**
 * Controls whether the Express web process runs scheduled cron jobs in-process.
 * Defaults to `true` in `self_hosted` (single-container) and `false` in `cloud` (dedicated worker.ts).
 */
export function shouldRunCronJobs(env: NodeJS.ProcessEnv = process.env): boolean {
  const explicit = parseOptionalBool(env.RUN_CRON_JOBS);
  if (explicit !== null) return explicit;
  return getDeploymentMode(env) === 'self_hosted';
}

/**
 * Per-organization proxy RPM limit for noisy-neighbor protection.
 * `0` means unlimited (default in `self_hosted`); defaults to `3000` RPM in `cloud`.
 */
export function getOrgProxyRpmLimit(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.ORG_PROXY_RPM_LIMIT?.trim();
  if (raw !== undefined && raw !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.floor(parsed);
  }
  return getDeploymentMode(env) === 'cloud' ? 3000 : 0;
}

/**
 * BullMQ ingestion worker concurrency per process (defaults to 10).
 */
export function getIngestionWorkerConcurrency(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.INGESTION_WORKER_CONCURRENCY || 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 10;
  return Math.min(100, Math.floor(parsed));
}

/**
 * Controls whether new accounts must verify their email address before issuing proxy keys or outbound alerts.
 * Defaults to `true` in `cloud` mode and `false` in `self_hosted` mode.
 */
export function isEmailVerificationRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  const explicit = parseOptionalBool(env.REQUIRE_EMAIL_VERIFICATION);
  if (explicit !== null) return explicit;
  return getDeploymentMode(env) === 'cloud';
}

/**
 * Optional Cloudflare Turnstile CAPTCHA configuration for public auth endpoints.
 */
export function getTurnstileConfig(env: NodeJS.ProcessEnv = process.env): {
  enabled: boolean;
  siteKey: string | null;
  secretKey: string | null;
} {
  const siteKey = env.TURNSTILE_SITE_KEY?.trim() || null;
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim() || null;
  return {
    enabled: Boolean(siteKey && secretKey),
    siteKey,
    secretKey,
  };
}

/**
 * Returns which HTTP responsibilities this process serves:
 * - `all` (default): Dashboard API, static frontend, and `/proxy/*` gateway
 * - `api`: Dashboard/Management API + static frontend only (e.g. `app.costwatcher.dev`)
 * - `proxy`: High-throughput LLM reverse proxy only (e.g. `proxy.costwatcher.dev`)
 */
export function getServiceRole(env: NodeJS.ProcessEnv = process.env): ServiceRole {
  const raw = env.SERVICE_ROLE?.trim().toLowerCase() as ServiceRole | undefined;
  if (raw && VALID_SERVICE_ROLES.has(raw)) {
    return raw;
  }
  return 'all';
}

/**
 * Checks whether an email is listed in `SUPER_ADMIN_EMAILS` (comma-separated) for platform operator access.
 */
export function isSuperAdminEmail(email?: string | null, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!email) return false;
  const raw = env.SUPER_ADMIN_EMAILS?.trim();
  if (!raw) return false;
  const normalized = email.trim().toLowerCase();
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}

/**
 * Parses Express `trust proxy` configuration from `TRUST_PROXY`.
 * Defaults to `1` in production (single reverse proxy hop like Nginx/Caddy/Render) and `false` in dev.
 */
export function parseTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean | number | string {
  const raw = env.TRUST_PROXY?.trim();
  if (!raw) {
    return env.NODE_ENV === 'production' ? 1 : false;
  }
  const lower = raw.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}
