export type DeploymentMode = 'self_hosted' | 'cloud';
export type SignupMode = 'open' | 'first_org_only' | 'closed';

const VALID_SIGNUP_MODES = new Set<SignupMode>(['open', 'first_org_only', 'closed']);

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
