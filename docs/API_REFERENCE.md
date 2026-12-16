# CostWatcher Proxy & SDK Integration Guide

CostWatcher sits transparently between your applications and upstream AI providers. It authenticates requests with a scoped team/project key, checks guardrails (expiration, allowed models, RPM limits, budgets), optionally serves exact-match cached responses, injects your encrypted upstream provider key, forwards the request (JSON, SSE streaming, or binary/multipart), and asynchronously logs token usage and costs.

> **Interactive Management API Docs:** Every running CostWatcher instance serves a live OpenAPI 3.0 explorer at `GET /api/docs` (and raw spec at `GET /api/docs/openapi.json`).

---

## Supported Providers & Base URLs

Point your SDK's `baseURL` to `https://<your-costwatcher-host>/proxy/<provider>`:

| Provider Slug | Upstream Target | Auth Injected by CostWatcher |
|---|---|---|
| `openai` | `https://api.openai.com/v1` | `Authorization: Bearer <key>` |
| `anthropic` | `https://api.anthropic.com/v1` | `x-api-key: <key>` |
| `gemini` | `https://generativelanguage.googleapis.com` | `x-goog-api-key: <key>` |
| `groq` | `https://api.groq.com/openai/v1` | `Authorization: Bearer <key>` |
| `openrouter` | `https://openrouter.ai/api/v1` | `Authorization: Bearer <key>` |
| `together` | `https://api.together.xyz/v1` | `Authorization: Bearer <key>` |
| `deepseek` | `https://api.deepseek.com/v1` | `Authorization: Bearer <key>` |
| `custom` | Configured `custom_base_url` (Ollama, vLLM, Azure OpenAI, LiteLLM) | `Authorization: Bearer <key>` |

> Any provider can also specify a `custom_base_url` under **Settings → Provider Integrations**. For private/local URLs (e.g. `http://host.docker.internal:11434/v1`), set `ALLOW_PRIVATE_PROVIDER_URLS=true` in `.env`.

---

## Request & Response Headers

### Request Headers (Client → CostWatcher)
| Header | Required | Purpose |
|---|---|---|
| `X-CostWatcher-Key` | **Yes** | Team/project API key (`cw_...`) generated under **Teams**. |
| `X-CostWatcher-End-User` | No | Attributes spend to an end-user ID (populates **Top End Users** on Dashboard). |
| `X-CostWatcher-Tag-<name>` | No | Arbitrary attribution tags (e.g. `X-CostWatcher-Tag-env: prod`, `X-CostWatcher-Tag-feature: summarizer`). |

### Response Headers (CostWatcher → Client)
| Header | Meaning |
|---|---|
| `X-CostWatcher-Cache: HIT` | Served directly from Redis exact-match prompt cache at `$0.00` cost. |
| `X-CostWatcher-Budget-Warning: exceeded` | Team monthly budget exceeded in soft `alert` mode (request still allowed). |
| `X-RateLimit-Limit` / `X-RateLimit-Remaining` | Returned when per-key `rate_limit_rpm` is configured. |
| `Retry-After` | Seconds until the current rate-limit window resets (on `HTTP 429`). |

---

## Framework & SDK Examples

### 1. OpenAI SDK (Node.js / TypeScript)

```ts
import OpenAI from "openai";

const openai = new OpenAI({
  baseURL: "https://costwatcher.yourdomain.com/proxy/openai/v1",
  apiKey: "costwatcher-managed", // intercepted & replaced by CostWatcher
  defaultHeaders: {
    "X-CostWatcher-Key": process.env.COSTWATCHER_KEY!,
    "X-CostWatcher-End-User": "user_123",
    "X-CostWatcher-Tag-env": "production",
  },
});

// Works for both standard and streaming (`stream: true`) calls
const res = await openai.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "Summarize this ticket." }],
});
```

### 2. OpenAI SDK (Python)

```python
import os
from openai import OpenAI

client = OpenAI(
    base_url="https://costwatcher.yourdomain.com/proxy/openai/v1",
    api_key="costwatcher-managed",
    default_headers={
        "X-CostWatcher-Key": os.environ["COSTWATCHER_KEY"],
        "X-CostWatcher-End-User": "user_123",
        "X-CostWatcher-Tag-service": "support-bot",
    },
)

res = client.chat.completions.create(
    model="gpt-4o-mini",
    messages=[{"role": "user", "content": "Hello!"}],
)
```

### 3. Anthropic SDK (Node.js & Python)

```ts
import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
  baseURL: "https://costwatcher.yourdomain.com/proxy/anthropic",
  apiKey: "costwatcher-managed",
  defaultHeaders: {
    "X-CostWatcher-Key": process.env.COSTWATCHER_KEY!,
    "X-CostWatcher-Tag-team": "product",
  },
});

const msg = await anthropic.messages.create({
  model: "claude-3-5-sonnet-20241022",
  max_tokens: 512,
  messages: [{ role: "user", content: "Draft release notes." }],
});
```

### 4. Google Gemini (cURL / REST)

```bash
curl https://costwatcher.yourdomain.com/proxy/gemini/v1beta/models/gemini-2.5-flash:generateContent \
  -H "Content-Type: application/json" \
  -H "X-CostWatcher-Key: $COSTWATCHER_KEY" \
  -H "X-CostWatcher-Tag-env: staging" \
  -d '{
    "contents": [{"parts": [{"text": "Explain token caching in one sentence."}]}]
  }'
```

### 5. Vercel AI SDK (`@ai-sdk/openai`)

```ts
import { createOpenAI } from "@ai-sdk/openai";
import { generateText } from "ai";

const openai = createOpenAI({
  baseURL: "https://costwatcher.yourdomain.com/proxy/openai/v1",
  apiKey: "costwatcher-managed",
  headers: {
    "X-CostWatcher-Key": process.env.COSTWATCHER_KEY!,
    "X-CostWatcher-Tag-app": "nextjs-chat",
  },
});

const { text } = await generateText({
  model: openai("gpt-4o-mini"),
  prompt: "Write a concise SQL query for monthly active users.",
});
```

### 6. LangChain (Python & JS)

```python
import os
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(
    model="gpt-4o-mini",
    base_url="https://costwatcher.yourdomain.com/proxy/openai/v1",
    api_key="costwatcher-managed",
    default_headers={
        "X-CostWatcher-Key": os.environ["COSTWATCHER_KEY"],
        "X-CostWatcher-Tag-pipeline": "rag-qa",
    },
)
```

### 7. Self-Hosted Ollama / vLLM (`custom` provider)

1. Set `ALLOW_PRIVATE_PROVIDER_URLS=true` in `.env`.
2. In **Settings → Provider Integrations**, connect **Custom OpenAI-Compatible** with `Custom Base URL = http://host.docker.internal:11434/v1` (Ollama) and any placeholder API key (e.g. `ollama`).
3. Add a pricing rule under **Settings → Model Pricing** (or `$0` to track token/request volume only).
4. Point your OpenAI SDK at `http://localhost:3000/proxy/custom/v1`.

---

## Proxy Error Codes

| HTTP Status | Source | Cause |
|---|---|---|
| `401 Unauthorized` | CostWatcher | Missing, invalid, revoked, or expired `X-CostWatcher-Key`. |
| `403 Forbidden` | CostWatcher | Requested model is not in the key's `allowed_models` allowlist. |
| `413 Payload Too Large` | CostWatcher | Request body exceeded `PROXY_MAX_BODY_SIZE` (default `25mb`). |
| `429 Too Many Requests` | CostWatcher | Team monthly budget exhausted (`enforcement_mode = block`), per-key `rate_limit_rpm` hit, or org RPM limit hit. |
| `502 Bad Gateway` | CostWatcher | Upstream provider unreachable after retries (`PROXY_MAX_RETRIES`). |
| `504 Gateway Timeout` | CostWatcher | Upstream provider exceeded `PROXY_UPSTREAM_TIMEOUT_MS` (default `60000` ms). |
| *Other `4xx`/`5xx`* | Upstream Provider | Forwarded transparently with the provider's original status code and body. |
