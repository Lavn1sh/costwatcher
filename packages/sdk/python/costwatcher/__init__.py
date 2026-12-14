"""Lightweight Python helpers for routing LLM SDK clients through CostWatcher."""

from typing import Any, Dict, Optional


def build_costwatcher_headers(
    team_api_key: str,
    end_user_id: Optional[str] = None,
    tags: Optional[Dict[str, str]] = None,
    extra_headers: Optional[Dict[str, str]] = None,
) -> Dict[str, str]:
    """Build standard CostWatcher attribution headers."""
    headers: Dict[str, str] = {}
    if extra_headers:
        headers.update(extra_headers)
    headers["X-CostWatcher-Key"] = team_api_key
    if end_user_id:
        headers["X-CostWatcher-End-User"] = end_user_id
    if tags:
        for key, value in tags.items():
            headers[f"X-CostWatcher-Tag-{key}"] = str(value)
    return headers


def create_costwatcher_openai(
    costwatcher_url: str,
    team_api_key: str,
    provider: str = "openai",
    end_user_id: Optional[str] = None,
    tags: Optional[Dict[str, str]] = None,
    **kwargs: Any,
) -> Any:
    """Create an `openai.OpenAI` client configured to route through CostWatcher."""
    from openai import OpenAI

    base = costwatcher_url.rstrip("/")
    default_headers = build_costwatcher_headers(
        team_api_key=team_api_key,
        end_user_id=end_user_id,
        tags=tags,
        extra_headers=kwargs.pop("default_headers", None),
    )
    return OpenAI(
        base_url=f"{base}/proxy/{provider}/v1",
        api_key=kwargs.pop("api_key", "costwatcher-managed"),
        default_headers=default_headers,
        **kwargs,
    )


def create_costwatcher_anthropic(
    costwatcher_url: str,
    team_api_key: str,
    end_user_id: Optional[str] = None,
    tags: Optional[Dict[str, str]] = None,
    **kwargs: Any,
) -> Any:
    """Create an `anthropic.Anthropic` client configured to route through CostWatcher."""
    from anthropic import Anthropic

    base = costwatcher_url.rstrip("/")
    default_headers = build_costwatcher_headers(
        team_api_key=team_api_key,
        end_user_id=end_user_id,
        tags=tags,
        extra_headers=kwargs.pop("default_headers", None),
    )
    return Anthropic(
        base_url=f"{base}/proxy/anthropic",
        api_key=kwargs.pop("api_key", "costwatcher-managed"),
        default_headers=default_headers,
        **kwargs,
    )


__all__ = [
    "build_costwatcher_headers",
    "create_costwatcher_openai",
    "create_costwatcher_anthropic",
]
