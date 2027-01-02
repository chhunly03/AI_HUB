"""Best-effort Telegram alerts for unexpected AI service failures."""
from __future__ import annotations

import json
import logging
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any

logger = logging.getLogger(__name__)
_last_alerts: dict[str, float] = {}


def _safe(value: Any, limit: int = 600) -> str:
    text = str(value or "Unknown error")
    text = re.sub(r"https?://[^\s?]+\?[^\s]+", "[URL with query redacted]", text)
    text = re.sub(
        r"(?i)(authorization|cookie|token|secret|password|api[_-]?key)\s*[:=]\s*[^\s,;]+",
        r"\1=[redacted]",
        text,
    )
    return re.sub(r"[\r\n\t]+", " ", text)[:limit]


def notify_developer_error(
    error: BaseException,
    source: str,
    *,
    context: dict[str, Any] | None = None,
) -> None:
    token = os.getenv("TELEGRAM_TOKEN")
    chat_id = os.getenv("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        logger.warning(
            "Developer Telegram alerts are not configured (TELEGRAM_TOKEN/TELEGRAM_CHAT_ID)."
        )
        return

    message = _safe(error)
    fingerprint = f"{source}|{message}"
    now = datetime.now(timezone.utc).timestamp()
    if now - _last_alerts.get(fingerprint, 0) < 60:
        return
    _last_alerts[fingerprint] = now
    for key, timestamp in list(_last_alerts.items()):
        if now - timestamp > 600:
            _last_alerts.pop(key, None)

    lines = [
        "🚨 AI_HUB AI-service error",
        f"Environment: {_safe(os.getenv('APP_ENV', 'local'), 40)}",
        f"Source: {_safe(source, 120)}",
        f"Time: {datetime.now(timezone.utc).isoformat()}",
        f"Error: {message}",
    ]
    for key, value in list((context or {}).items())[:8]:
        if re.search(r"(?i)authorization|cookie|token|secret|password|api[_-]?key", key):
            continue
        lines.append(f"{_safe(key, 50)}: {_safe(value, 160)}")

    body = urllib.parse.urlencode(
        {"chat_id": chat_id, "text": "\n".join(lines)}
    ).encode()
    request = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            result = json.loads(response.read().decode("utf-8"))
            if not result.get("ok"):
                logger.error("Telegram developer alert was rejected by Telegram.")
    except Exception as alert_error:
        logger.error("Could not deliver developer Telegram alert: %s", _safe(alert_error, 180))
