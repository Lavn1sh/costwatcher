import { getTurnstileConfig } from '../config/runtime';

/**
 * Verifies a Cloudflare Turnstile response token when TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY are configured.
 * Passes automatically (returns true) when Turnstile is not configured.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string
): Promise<{ ok: boolean; error?: string }> {
  const cfg = getTurnstileConfig();
  if (!cfg.enabled || !cfg.secretKey) {
    return { ok: true };
  }

  if (!token || typeof token !== 'string' || !token.trim()) {
    return { ok: false, error: 'Bot verification challenge is required.' };
  }

  try {
    const form = new URLSearchParams({
      secret: cfg.secretKey,
      response: token.trim(),
    });
    if (remoteIp) form.set('remoteip', remoteIp);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });

    if (!res.ok) {
      return { ok: false, error: 'Bot verification service returned an error.' };
    }

    const data = (await res.json()) as { success?: boolean };
    if (!data.success) {
      return { ok: false, error: 'Bot verification failed. Please retry.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach bot verification service.' };
  }
}
