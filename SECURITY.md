# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in CostWatcher (especially involving multi-tenant isolation, API key authentication, proxy SSRF, or encryption of stored provider credentials), please **do not** open a public GitHub issue.

Instead, report it privately via GitHub Security Advisories on this repository with:
1. A description of the vulnerability and its potential impact
2. Reproduction steps or a minimal proof of concept
3. Affected version / commit hash

We aim to acknowledge reports within 48 hours and publish a fix and advisory promptly once verified.

## Security Architecture Highlights

- **Provider API Keys:** Encrypted at rest using AES-256-GCM (`ENCRYPTION_KEY`) and cached in Redis strictly as ciphertext. Rotate keys via `npm run key:rotate --workspace=@costwatcher/server`.
- **Sessions:** Short-lived JWT access tokens (in memory) paired with rotating `httpOnly` refresh cookies (`cw_refresh`) with replay detection.
- **SSRF Defense:** Custom upstream provider base URLs reject private/loopback/link-local hosts unless `ALLOW_PRIVATE_PROVIDER_URLS=true` is explicitly configured for self-hosted private gateways.
- **Webhook Integrity:** Outbound HTTP webhooks are signed with HMAC-SHA256 (`X-CostWatcher-Timestamp` and `X-CostWatcher-Signature`).
