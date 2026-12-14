# CostWatcher Python SDK

Lightweight helpers for routing `openai` and `anthropic` Python SDK clients through your CostWatcher proxy with automatic team, end-user, and custom tag attribution.

## Install

```bash
pip install -e ./packages/sdk/python[openai,anthropic]
```

## Usage

```python
import os
from costwatcher import create_costwatcher_openai

client = create_costwatcher_openai(
    costwatcher_url="https://costwatcher.yourdomain.com",
    team_api_key=os.environ["COSTWATCHER_TEAM_KEY"],
    end_user_id="user_42",
    tags={"env": "production", "feature": "copilot"},
)

resp = client.chat.completions.create(
    model="gpt-4o-mini",
    messages=[{"role": "user", "content": "Hello!"}],
)
```
