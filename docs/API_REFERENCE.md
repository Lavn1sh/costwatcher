# CostWatcher API Reference

CostWatcher acts as a transparent proxy between your application and your AI providers (OpenAI, Anthropic, Gemini). It captures usage, logs costs, enforces budgets, and then forwards the request exactly as the provider expects it.

## Base URL Configuration

To route your requests through CostWatcher, simply change the `baseURL` in your LLM SDKs to point to your deployed CostWatcher instance, appended with `/proxy/<provider>`.

Currently supported providers:
- `openai` (https://api.openai.com/v1)
- `anthropic` (https://api.anthropic.com/v1)
- `gemini` (https://generativelanguage.googleapis.com)
- `groq` (https://api.groq.com/openai/v1)

## Authentication

CostWatcher completely replaces your need to distribute actual OpenAI or Anthropic API keys to your team or your services. 

Instead:
1. An Org Admin links the real Provider API keys via the CostWatcher dashboard.
2. A Team Lead creates a **CostWatcher API Key** for their specific team.
3. The client application authenticates against the CostWatcher proxy using a special `X-CostWatcher-Key` header.

CostWatcher will identify the team, fetch the linked provider key in the background, and seamlessly inject the real `Authorization: Bearer <real_key>` header before sending it to the provider.

---

## Example Usage

### OpenAI (Node.js SDK)

```javascript
import OpenAI from "openai";

const openai = new OpenAI({
  // Point the base URL to your deployed CostWatcher instance
  baseURL: "https://costwatcher.yourdomain.com/proxy/openai",
  
  // This is required by the SDK, but CostWatcher intercepts it. 
  // You can pass a dummy string if CostWatcher is handling the injection.
  apiKey: "dummy-key", 
  
  // Pass the actual CostWatcher key in the headers
  defaultHeaders: {
    "X-CostWatcher-Key": process.env.COSTWATCHER_TEAM_KEY
  }
});

const response = await openai.chat.completions.create({
  model: "gpt-4-turbo",
  messages: [{ role: "user", content: "Hello world!" }],
});
```

### Python (Requests)

```python
import requests
import os

response = requests.post(
    "https://costwatcher.yourdomain.com/proxy/openai/chat/completions",
    headers={
        "X-CostWatcher-Key": os.getenv("COSTWATCHER_TEAM_KEY"),
        "Content-Type": "application/json"
    },
    json={
        "model": "gpt-4-turbo",
        "messages": [{"role": "user", "content": "Hello world!"}]
    }
)
```

## Error Handling

If a request fails validation at the CostWatcher level (e.g. invalid key, budget exceeded, rate limit hit), it will return a 4xx error with a JSON payload:

```json
{
  "error": "Budget exceeded for this team."
}
```

If the request is successfully forwarded to the provider, but the provider returns an error (e.g. model not found), CostWatcher will blindly return the provider's exact HTTP status code and response payload.
