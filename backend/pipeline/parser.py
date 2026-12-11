"""
Log Parser module.
Handles standard application logs, HDFS, BGL (normal & anomalous),
Apache/Nginx access logs, Syslog, JSON-lines, structured CSV,
and multiline stack-trace grouping.
"""

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union
import pandas as pd
from dateutil import parser as date_parser

# Canonical severity levels
SEVERITY_LEVELS = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL", "UNKNOWN"}

# Mapping common variations to canonical severity
LEVEL_MAP = {
    "DEBUG": "DEBUG",
    "DBG": "DEBUG",
    "TRACE": "DEBUG",
    "INFO": "INFO",
    "INF": "INFO",
    "NOTICE": "INFO",
    "WARN": "WARNING",
    "WARNING": "WARNING",
    "ERR": "ERROR",
    "ERROR": "ERROR",
    "FAIL": "ERROR",
    "FAILURE": "ERROR",
    "CRIT": "CRITICAL",
    "CRITICAL": "CRITICAL",
    "FATAL": "CRITICAL",
    "SEVERE": "CRITICAL",
    "EMERG": "CRITICAL",
    "EMERGENCY": "CRITICAL",
    "ALERT": "CRITICAL",
}

# Patterns indicating a multiline stack-trace continuation line
MULTILINE_CONTINUATION_RE = re.compile(
    r"^(?:\s+at\s+|\s+\.\.\.\s+\d+\s+more|Caused by:|Traceback \(most recent call last\):|\s+File\s+\"|\s{2,}\S|\t+\S)"
)

# Named format patterns: (format_name, compiled_regex)
FORMAT_PATTERNS: List[Tuple[str, re.Pattern]] = [
    # Standard: 2026-11-18 10:00:01 INFO [component] message
    (
        "standard",
        re.compile(
            r"^(?P<timestamp>\d{4}[-/]\d{2}[-/]\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+"
            r"(?P<level>[A-Za-z]+)\s+"
            r"(?:\[(?P<component>[^\]]+)\]\s+)?(?P<message>.*)$"
        ),
    ),
    # Bracketed: [2026-11-18 10:00:01] [INFO] [component] message
    (
        "bracketed",
        re.compile(
            r"^\[(?P<timestamp>[^\]]+)\]\s+"
            r"\[(?P<level>[A-Za-z]+)\]\s+"
            r"(?:\[(?P<component>[^\]]+)\]\s+)?(?P<message>.*)$"
        ),
    ),
    # HDFS LogHub: 081109 203615 148 INFO dfs.DataNode$PacketResponder: message
    (
        "hdfs",
        re.compile(
            r"^(?P<date>\d{6})\s+(?P<time>\d{6})\s+\d+\s+"
            r"(?P<level>[A-Za-z]+)\s+"
            r"(?P<component>[^:]+):\s+(?P<message>.*)$"
        ),
    ),
    # BGL LogHub (both normal '-' and anomalous alert tags like APPREAD, KERNDTLB)
    (
        "bgl",
        re.compile(
            r"^(?P<bgl_label>\S+)\s+(?P<epoch>\d+)\s+\S+\s+\S+\s+"
            r"(?P<timestamp>\d{4}-\d{2}-\d{2}-\d{2}\.\d{2}\.\d{2}\.\d+)\s+"
            r"\S+\s+\S+\s+(?P<component>\S+)\s+"
            r"(?P<level>[A-Za-z]+)\s+(?P<message>.*)$"
        ),
    ),
    # Apache / Nginx Common or Combined Log Format
    (
        "apache_nginx",
        re.compile(
            r"^(?P<client_ip>\S+)\s+\S+\s+\S+\s+\[(?P<timestamp>[^\]]+)\]\s+"
            r"\"(?P<request>[^\"]+)\"\s+(?P<status>\d{3})\s+(?P<bytes>\S+)(?P<rest>.*)$"
        ),
    ),
    # Hyphenated: 2026-11-18 10:00:01 - component - INFO - message
    (
        "hyphenated",
        re.compile(
            r"^(?P<timestamp>\d{4}[-/]\d{2}[-/]\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?)\s*-\s*"
            r"(?P<component>[^\-]+)\s*-\s*"
            r"(?P<level>[A-Za-z]+)\s*-\s*(?P<message>.*)$"
        ),
    ),
    # Syslog: Nov 18 10:00:01 hostname service[1234]: message
    (
        "syslog",
        re.compile(
            r"^(?P<timestamp>[A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2})\s+"
            r"(?:\S+\s+)?(?P<component>[^\s:]+)(?:\[\d+\])?:\s+(?P<message>.*)$"
        ),
    ),
]


def normalize_level(raw_level: Optional[str], default: str = "UNKNOWN") -> str:
    """Normalize log level variations to canonical uppercase levels."""
    if not raw_level:
        return default
    clean = str(raw_level).strip().upper()
    return LEVEL_MAP.get(clean, default)


def _to_utc_naive(dt: datetime) -> datetime:
    """Convert timezone-aware datetimes to UTC naive for consistent Pandas resampling."""
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def parse_timestamp(raw_ts: str) -> Optional[datetime]:
    """Parse timestamp string into a UTC-naive datetime object."""
    if not raw_ts:
        return None
    raw_ts = str(raw_ts).strip()
    try:
        # BGL format: 2005-06-03-15.42.50.675872
        if len(raw_ts) > 19 and raw_ts[10] == "-" and raw_ts[13] == ".":
            formatted = f"{raw_ts[:10]} {raw_ts[11:13]}:{raw_ts[14:16]}:{raw_ts[17:19]}"
            return datetime.strptime(formatted, "%Y-%m-%d %H:%M:%S")
        # Apache/Nginx format: 10/Oct/2000:13:55:36 -0700
        if "/" in raw_ts and ":" in raw_ts:
            try:
                return _to_utc_naive(datetime.strptime(raw_ts, "%d/%b/%Y:%H:%M:%S %z"))
            except ValueError:
                try:
                    return datetime.strptime(raw_ts.split()[0], "%d/%b/%Y:%H:%M:%S")
                except ValueError:
                    pass
        dt = date_parser.parse(raw_ts.replace(",", "."))
        return _to_utc_naive(dt)
    except (ValueError, OverflowError, TypeError):
        return None


def _try_parse_json_line(line: str, fallback_ts: Optional[datetime]) -> Optional[dict]:
    """Parse structured JSON log line if valid JSON object."""
    if not line.startswith("{"):
        return None
    try:
        obj = json.loads(line)
        if not isinstance(obj, dict):
            return None
    except json.JSONDecodeError:
        return None

    raw_ts = obj.get("timestamp") or obj.get("ts") or obj.get("time") or obj.get("@timestamp")
    ts = parse_timestamp(str(raw_ts)) if raw_ts else None
    ts_source = "parsed" if ts is not None else "inferred"

    raw_lvl = obj.get("level") or obj.get("severity") or obj.get("loglevel")
    level = normalize_level(raw_lvl, default="UNKNOWN")
    component = str(obj.get("component") or obj.get("service") or obj.get("logger") or "system").strip()
    message = str(obj.get("message") or obj.get("msg") or obj.get("error") or line).strip()

    return {
        "timestamp": ts if ts is not None else fallback_ts,
        "level": level,
        "component": component,
        "message": message,
        "raw": line,
        "parse_status": "parsed",
        "timestamp_source": ts_source,
        "source_format": "json",
    }


def parse_line(line: str, fallback_ts: Optional[datetime] = None) -> Optional[dict]:
    """
    Parse a single log line into a structured dictionary.
    Returns None if line is blank or comment.
    """
    stripped = line.strip()
    if not stripped or stripped.startswith("#"):
        return None

    json_parsed = _try_parse_json_line(stripped, fallback_ts)
    if json_parsed is not None:
        return json_parsed

    for fmt_name, pattern in FORMAT_PATTERNS:
        match = pattern.match(stripped)
        if match:
            data = match.groupdict()
            ts: Optional[datetime] = None

            if "date" in data and "time" in data:
                try:
                    ts = datetime.strptime(f"20{data['date']} {data['time']}", "%Y%m%d %H%M%S")
                except ValueError:
                    ts = None
            elif data.get("timestamp"):
                ts = parse_timestamp(data["timestamp"])

            ts_source = "parsed" if ts is not None else "inferred"
            if ts is None:
                ts = fallback_ts

            if fmt_name == "apache_nginx":
                status_code = int(data.get("status", 200))
                if status_code >= 500:
                    level = "ERROR"
                elif status_code >= 400:
                    level = "WARNING"
                else:
                    level = "INFO"
                component = "http"
                message = f"{data.get('request', '')} -> HTTP {status_code} ({data.get('bytes', '-')} bytes)".strip()
            else:
                # Syslog omits severity; look inside message or mark UNKNOWN
                raw_lvl = data.get("level")
                if raw_lvl:
                    level = normalize_level(raw_lvl, default="UNKNOWN")
                else:
                    level = _infer_level_from_tokens(data.get("message", ""))
                component = (data.get("component") or "system").strip()
                message = (data.get("message") or "").strip()

            return {
                "timestamp": ts,
                "level": level,
                "component": component,
                "message": message,
                "raw": stripped,
                "parse_status": "parsed",
                "timestamp_source": ts_source,
                "source_format": fmt_name,
            }

    # Unrecognized / malformed line: preserve honestly instead of claiming it parsed cleanly
    detected_level = _infer_level_from_tokens(stripped)
    return {
        "timestamp": fallback_ts,
        "level": detected_level,
        "component": "unstructured",
        "message": stripped,
        "raw": stripped,
        "parse_status": "unrecognized",
        "timestamp_source": "inferred",
        "source_format": "unknown",
    }


def _infer_level_from_tokens(text: str) -> str:
    """Scan tokens for known severity labels; return UNKNOWN if none found."""
    for word in text.split():
        clean_word = word.strip("[]():,").upper()
        if clean_word in LEVEL_MAP:
            return LEVEL_MAP[clean_word]
    return "UNKNOWN"


def _compute_parsing_quality(df: pd.DataFrame) -> Dict[str, Any]:
    """Summarize parsing coverage, detected format, and missing/unknown counts."""
    total = len(df)
    if total == 0:
        return {
            "total_records": 0,
            "parsed_records": 0,
            "unrecognized_records": 0,
            "parse_success_rate": 0.0,
            "detected_format": "none",
            "missing_timestamps": 0,
            "unknown_severity": 0,
        }

    parsed_count = int((df["parse_status"] == "parsed").sum())
    unrecognized_count = total - parsed_count
    missing_ts = int((df["timestamp_source"] != "parsed").sum())
    unknown_sev = int((df["level"] == "UNKNOWN").sum())

    formats = df[df["source_format"] != "unknown"]["source_format"]
    detected_format = str(formats.mode().iloc[0]) if not formats.empty else "unknown"

    return {
        "total_records": total,
        "parsed_records": parsed_count,
        "unrecognized_records": unrecognized_count,
        "parse_success_rate": round((parsed_count / total) * 100.0, 1),
        "detected_format": detected_format,
        "missing_timestamps": missing_ts,
        "unknown_severity": unknown_sev,
    }


def parse_log_file(file_path: Union[str, Path]) -> pd.DataFrame:
    """
    Parse a log file (.log, .txt, .csv) into a normalized pandas DataFrame.
    Attaches parsing quality metadata in df.attrs["parsing_quality"].
    """
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Log file not found: {path}")

    if path.suffix.lower() == ".csv":
        return _parse_csv(path)

    records: List[dict] = []
    last_valid_ts: Optional[datetime] = None

    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for raw_line in f:
            rstrip_line = raw_line.rstrip("\r\n")
            stripped = rstrip_line.strip()
            if not stripped or stripped.startswith("#"):
                continue

            # Group multiline stack-trace lines onto the preceding record
            if records and MULTILINE_CONTINUATION_RE.match(rstrip_line):
                records[-1]["message"] = f"{records[-1]['message']} | {stripped}"
                records[-1]["raw"] = f"{records[-1]['raw']}\n{rstrip_line}"
                continue

            parsed = parse_line(rstrip_line, fallback_ts=last_valid_ts)
            if parsed:
                if parsed["timestamp"] and parsed["timestamp_source"] == "parsed":
                    last_valid_ts = parsed["timestamp"]
                records.append(parsed)

    columns = [
        "log_id",
        "timestamp",
        "level",
        "component",
        "message",
        "raw",
        "parse_status",
        "timestamp_source",
        "source_format",
    ]
    if not records:
        empty_df = pd.DataFrame(columns=columns)
        empty_df.attrs["parsing_quality"] = _compute_parsing_quality(empty_df)
        return empty_df

    df = pd.DataFrame(records)

    # Generate sequential synthetic timestamps if none could be parsed
    if df["timestamp"].isna().all():
        base_time = datetime(2026, 11, 18, 10, 0, 0)
        df["timestamp"] = [base_time + pd.Timedelta(seconds=i) for i in range(len(df))]
        df["timestamp_source"] = "synthetic"
    else:
        df["timestamp"] = pd.to_datetime(df["timestamp"]).ffill().bfill()

    df = df.sort_values(by="timestamp").reset_index(drop=True)
    df.insert(0, "log_id", [f"L{i + 1:05d}" for i in range(len(df))])
    df.attrs["parsing_quality"] = _compute_parsing_quality(df)
    return df


def _parse_csv(path: Path) -> pd.DataFrame:
    """Parse structured CSV with flexible column matching."""
    df_raw = pd.read_csv(path)
    col_map = {}

    for col in df_raw.columns:
        norm = col.strip().lower()
        if norm in ("timestamp", "time", "date", "datetime"):
            col_map[col] = "timestamp"
        elif norm in ("level", "severity", "loglevel", "type"):
            col_map[col] = "level"
        elif norm in ("component", "service", "source", "logger", "module"):
            col_map[col] = "component"
        elif norm in ("message", "msg", "content", "log", "text"):
            col_map[col] = "message"

    df = df_raw.rename(columns=col_map)
    has_ts = "timestamp" in df.columns
    has_lvl = "level" in df.columns

    if "component" not in df.columns:
        df["component"] = "system"
    if not has_lvl:
        df["level"] = "UNKNOWN"
    if "message" not in df.columns:
        df["message"] = ""
    if not has_ts:
        base_time = datetime(2026, 11, 18, 10, 0, 0)
        df["timestamp"] = [base_time + pd.Timedelta(seconds=i) for i in range(len(df))]
        df["timestamp_source"] = "synthetic"
    else:
        parsed_ts = pd.to_datetime(df["timestamp"], errors="coerce", utc=True).dt.tz_localize(None)
        df["timestamp_source"] = parsed_ts.notna().map(lambda ok: "parsed" if ok else "inferred")
        if parsed_ts.isna().all():
            base_time = datetime(2026, 11, 18, 10, 0, 0)
            df["timestamp"] = [base_time + pd.Timedelta(seconds=i) for i in range(len(df))]
            df["timestamp_source"] = "synthetic"
        else:
            df["timestamp"] = parsed_ts.ffill().bfill()

    df["level"] = df["level"].astype(str).apply(lambda v: normalize_level(v, default="UNKNOWN"))
    df["component"] = df["component"].astype(str)
    df["message"] = df["message"].astype(str)
    df["raw"] = df["message"]
    df["parse_status"] = "parsed"
    df["source_format"] = "csv"

    df = df[
        ["timestamp", "level", "component", "message", "raw", "parse_status", "timestamp_source", "source_format"]
    ].sort_values(by="timestamp").reset_index(drop=True)
    df.insert(0, "log_id", [f"L{i + 1:05d}" for i in range(len(df))])
    df.attrs["parsing_quality"] = _compute_parsing_quality(df)
    return df
