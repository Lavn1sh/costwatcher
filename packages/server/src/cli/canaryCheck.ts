/**
 * Synthetic health, readiness, and optional proxy canary probe for Cloud SRE / uptime monitors.
 *
 * Usage:
 *   CANARY_API_URL=https://app.costwatcher.dev \
 *   CANARY_PROXY_URL=https://proxy.costwatcher.dev \
 *   METRICS_TOKEN=... \
 *   npm run canary --workspace=@costwatcher/server
 */

interface CheckResult {
  name: string;
  ok: boolean;
  status?: number;
  latencyMs: number;
  detail?: string;
}

async function probe(name: string, url: string, init?: RequestInit, expectedStatus = 200): Promise<CheckResult> {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    const latencyMs = Number((performance.now() - t0).toFixed(1));
    const ok = res.status === expectedStatus;
    const text = ok ? undefined : (await res.text().catch(() => '')).slice(0, 200);
    return { name, ok, status: res.status, latencyMs, detail: text };
  } catch (err: any) {
    return {
      name,
      ok: false,
      latencyMs: Number((performance.now() - t0).toFixed(1)),
      detail: err?.message || 'Request failed',
    };
  }
}

async function main() {
  const apiUrl = (process.env.CANARY_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const proxyUrl = (process.env.CANARY_PROXY_URL || apiUrl).replace(/\/+$/, '');
  const metricsToken = process.env.METRICS_TOKEN?.trim();

  const checks: CheckResult[] = [];
  checks.push(await probe('api_health', `${apiUrl}/health`));
  checks.push(await probe('api_ready', `${apiUrl}/ready`));
  checks.push(
    await probe(
      'api_metrics',
      `${apiUrl}/metrics`,
      metricsToken ? { headers: { Authorization: `Bearer ${metricsToken}` } } : undefined
    )
  );

  if (proxyUrl !== apiUrl) {
    checks.push(await probe('proxy_health', `${proxyUrl}/health`));
    checks.push(await probe('proxy_ready', `${proxyUrl}/ready`));
  }

  // Verify proxy auth guardrail rejects missing keys quickly with 401
  checks.push(
    await probe(
      'proxy_auth_guard',
      `${proxyUrl}/proxy/openai/v1/chat/completions`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      401
    )
  );

  const allOk = checks.every((c) => c.ok);
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), ok: allOk, checks }, null, 2));
  process.exit(allOk ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
