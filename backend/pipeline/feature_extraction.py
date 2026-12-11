"""
Time-window feature extraction.
Aggregates parsed, templated logs into time windows and generates
numerical feature vectors capturing volume, errors, template diversity,
cascading service impact, retry loops, latency, and inactivity.
"""

import math
import re
from typing import List, Set
import numpy as np
import pandas as pd

LATENCY_RE = re.compile(r"(?:latency[=:]\s*|in\s+|after\s+)(\d+(?:\.\d+)?)\s*ms\b", re.IGNORECASE)
HTTP_5XX_RE = re.compile(
    r"(?:\bHTTP(?:/\d(?:\.\d)?)?\s+5\d{2}\b|\bstatus[=:]\s*5\d{2}\b|\b->\s*HTTP\s+5\d{2}\b)",
    re.IGNORECASE,
)

FEATURE_COLUMNS: List[str] = [
    "total_logs",
    "error_count",
    "warning_count",
    "critical_count",
    "error_ratio",
    "unique_events",
    "rare_events",
    "volume_change",
    "rare_ratio",
    "new_template_count",
    "affected_services",
    "repeated_error_count",
    "template_entropy",
    "avg_latency_ms",
    "http_5xx_ratio",
    "is_inactive",
]


def _shannon_entropy(series: pd.Series) -> float:
    """Compute Shannon entropy of event_id distribution within a window."""
    if series.empty:
        return 0.0
    counts = series.value_counts(normalize=True)
    return float(-sum(p * math.log2(p) for p in counts if p > 0))


def _extract_latency_ms(msg: str) -> float:
    m = LATENCY_RE.search(str(msg))
    return float(m.group(1)) if m else np.nan


def extract_window_features(
    df: pd.DataFrame,
    window_size: str = "1min",
    keep_empty_windows: bool = False,
    known_templates: Set[str] = None,
) -> pd.DataFrame:
    """
    Groups preprocessed logs into fixed time windows and calculates numerical features.
    If keep_empty_windows=True and span <= 500 windows, retains empty intervals (is_inactive=1).
    """
    if df.empty:
        return pd.DataFrame()

    df = df.copy()
    if not pd.api.types.is_datetime64_any_dtype(df["timestamp"]):
        df["timestamp"] = pd.to_datetime(df["timestamp"])

    for col in ["level", "event_id", "is_rare_event"]:
        if col not in df.columns:
            raise ValueError(f"Required column '{col}' missing from preprocessed DataFrame.")

    if "component" not in df.columns:
        df["component"] = "system"

    df["is_error"] = (df["level"] == "ERROR").astype(int)
    df["is_warning"] = (df["level"] == "WARNING").astype(int)
    df["is_critical"] = (df["level"] == "CRITICAL").astype(int)
    df["is_severe"] = df["level"].isin(["ERROR", "CRITICAL"]).astype(int)
    df["rare_int"] = df["is_rare_event"].astype(int)
    df["latency_ms"] = df["message"].apply(_extract_latency_ms)
    df["is_5xx"] = df["message"].astype(str).apply(lambda m: 1 if HTTP_5XX_RE.search(m) else 0)

    df = df.set_index("timestamp").sort_index()
    resampler = df.resample(window_size)

    agg_df = pd.DataFrame({
        "total_logs": resampler["message"].count(),
        "error_count": resampler["is_error"].sum(),
        "warning_count": resampler["is_warning"].sum(),
        "critical_count": resampler["is_critical"].sum(),
        "unique_events": resampler["event_id"].nunique(),
        "rare_events": resampler["rare_int"].sum(),
        "avg_latency_ms": resampler["latency_ms"].mean().fillna(0.0),
        "http_5xx_count": resampler["is_5xx"].sum(),
    })

    # Per-window complex aggregations (entropy, affected services, repeated errors, new templates)
    seen: Set[str] = set(known_templates) if known_templates else set()
    entropies: List[float] = []
    affected_svcs: List[int] = []
    repeated_errs: List[int] = []
    new_tpls: List[int] = []

    for _, group in resampler:
        if group.empty:
            entropies.append(0.0)
            affected_svcs.append(0)
            repeated_errs.append(0)
            new_tpls.append(0)
            continue

        entropies.append(round(_shannon_entropy(group["event_id"]), 4))
        severe_group = group[group["is_severe"] == 1]
        affected_svcs.append(int(severe_group["component"].nunique()) if not severe_group.empty else 0)
        repeated_errs.append(
            max(0, int(len(severe_group) - severe_group["event_id"].nunique())) if not severe_group.empty else 0
        )

        win_eids = set(group["event_id"].dropna().astype(str).tolist())
        unseen = win_eids - seen
        new_tpls.append(len(unseen))
        seen.update(win_eids)

    agg_df["template_entropy"] = entropies
    agg_df["affected_services"] = affected_svcs
    agg_df["repeated_error_count"] = repeated_errs
    agg_df["new_template_count"] = new_tpls

    # Retain empty windows only if requested and window span is bounded
    if not keep_empty_windows or len(agg_df) > 500:
        agg_df = agg_df[agg_df["total_logs"] > 0].copy()

    if agg_df.empty:
        return agg_df

    safe_total = agg_df["total_logs"].replace(0, 1)
    agg_df["is_inactive"] = (agg_df["total_logs"] == 0).astype(int)
    agg_df["error_ratio"] = ((agg_df["error_count"] + agg_df["critical_count"]) / safe_total).round(4)
    agg_df["rare_ratio"] = (agg_df["rare_events"] / safe_total).round(4)
    agg_df["http_5xx_ratio"] = (agg_df["http_5xx_count"] / safe_total).round(4)
    agg_df["avg_latency_ms"] = agg_df["avg_latency_ms"].round(2)

    prev_volume = agg_df["total_logs"].shift(1).fillna(agg_df["total_logs"].iloc[0]).replace(0, 1)
    agg_df["volume_change"] = (agg_df["total_logs"] / prev_volume).round(2)

    agg_df = agg_df.drop(columns=["http_5xx_count"])
    agg_df = agg_df.reset_index().rename(columns={"timestamp": "window_start"})
    return agg_df


def get_feature_matrix(feature_df: pd.DataFrame, columns: List[str] = None) -> pd.DataFrame:
    """
    Extract numerical feature columns for ML models.
    Missing columns default to 0.0 for backward compatibility.
    """
    cols = columns or FEATURE_COLUMNS
    out = pd.DataFrame(index=feature_df.index)
    for col in cols:
        out[col] = feature_df[col].astype(float) if col in feature_df.columns else 0.0
    return out
