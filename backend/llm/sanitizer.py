"""
PII & Secret Sanitizer for logs before sending context to external LLMs.
Redacts emails, Bearer/JWT tokens, and key-value secrets (password, api_key, token, secret).
"""

import re
from typing import List, Tuple

REDACTION_RULES: List[Tuple[re.Pattern, str]] = [
    # Bearer / JWT tokens
    (re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE), "Bearer <REDACTED_TOKEN>"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"), "<REDACTED_JWT>"),
    # Email addresses
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "<REDACTED_EMAIL>"),
    # Key=value or key: value secrets
    (
        re.compile(r"(?i)\b(password|passwd|pwd|secret|api_key|apikey|access_token|auth_token|token)\s*([=:])\s*['\"]?([^\s,'\";]+)['\"]?"),
        r"\1\2<REDACTED_SECRET>",
    ),
]


def sanitize_log_line(line: str) -> Tuple[str, int]:
    """
    Redact sensitive PII and credentials from a single log line.
    Returns (sanitized_line, redaction_count).
    """
    redactions = 0
    sanitized = line
    for pattern, replacement in REDACTION_RULES:
        sanitized, count = pattern.subn(replacement, sanitized)
        redactions += count
    return sanitized, redactions


def sanitize_logs(lines: List[str]) -> Tuple[List[str], int]:
    """
    Sanitize a list of log lines.
    Returns (sanitized_lines, total_redactions).
    """
    total = 0
    out: List[str] = []
    for line in lines:
        cleaned, count = sanitize_log_line(line)
        out.append(cleaned)
        total += count
    return out, total
