"""Targeted logging filters preventing OAuth callback secrets from hitting access logs."""

import logging
import re
from typing import Any

# Redacts query parameters on /api/github/callback (and custom prefixes ending in /github/callback).
CALLBACK_QUERY_PATTERN = re.compile(r"(/github/callback)\?[^\s\"']+")


def redact_callback_query(text: str) -> str:
    """Replace query parameters on GitHub OAuth callback URLs with [REDACTED]."""
    return CALLBACK_QUERY_PATTERN.sub(r"\1?[REDACTED]", text)


def _sanitize_arg(value: Any) -> Any:
    if isinstance(value, str):
        return redact_callback_query(value)
    return value


class OAuthCallbackLogFilter(logging.Filter):
    """Sanitizes query strings on GitHub OAuth callback requests in access logs."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_callback_query(record.msg)

        if isinstance(record.args, tuple):
            record.args = tuple(_sanitize_arg(arg) for arg in record.args)
        elif isinstance(record.args, dict):
            record.args = {k: _sanitize_arg(v) for k, v in record.args.items()}
        elif record.args is not None:
            record.args = _sanitize_arg(record.args)

        return True


def install_access_log_filters() -> None:
    """Idempotently attach OAuthCallbackLogFilter to uvicorn.access and its handlers."""
    access_logger = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, OAuthCallbackLogFilter) for f in access_logger.filters):
        access_logger.addFilter(OAuthCallbackLogFilter())

    for handler in access_logger.handlers:
        if not any(isinstance(f, OAuthCallbackLogFilter) for f in handler.filters):
            handler.addFilter(OAuthCallbackLogFilter())
