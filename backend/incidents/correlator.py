"""
Incident Correlator.
Merges adjacent anomalous time windows into unified incidents when they belong
to a contiguous outage or share affected services / error templates.
"""

from typing import Any, Dict, List, Set
import pandas as pd


def _window_severe_signatures(
    df_raw: pd.DataFrame,
    win_start: pd.Timestamp,
    win_end: pd.Timestamp,
) -> tuple[Set[str], Set[str]]:
    """Return (affected_services, severe_event_ids) for logs inside [win_start, win_end)."""
    mask = (df_raw["timestamp"] >= win_start) & (df_raw["timestamp"] < win_end)
    wlogs = df_raw[mask]
    severe = wlogs[wlogs["level"].isin(["CRITICAL", "ERROR", "WARNING"])]
    target = severe if not severe.empty else wlogs

    services = set(target["component"].dropna().astype(str).tolist()) if "component" in target.columns else set()
    eids = set(target["event_id"].dropna().astype(str).tolist()) if "event_id" in target.columns else set()
    return services, eids


def correlate_anomalous_windows(
    df_raw: pd.DataFrame,
    detected_df: pd.DataFrame,
    window_size: str = "1min",
) -> List[Dict[str, Any]]:
    """
    Group adjacent flagged windows into correlated incident groups.
    Returns a list of incident group dicts with start, end, window rows, and affected services.
    """
    if detected_df.empty or "is_anomaly" not in detected_df.columns:
        return []

    anomaly_windows = detected_df[detected_df["is_anomaly"]].copy()
    if anomaly_windows.empty:
        return []

    anomaly_windows["window_start"] = pd.to_datetime(anomaly_windows["window_start"])
    anomaly_windows = anomaly_windows.sort_values("window_start").reset_index(drop=True)
    window_delta = pd.Timedelta(window_size)

    groups: List[Dict[str, Any]] = []
    for _, row in anomaly_windows.iterrows():
        w_start = row["window_start"]
        w_end = w_start + window_delta
        services, eids = _window_severe_signatures(df_raw, w_start, w_end)

        if not groups:
            groups.append({
                "start": w_start,
                "end": w_end,
                "rows": [row],
                "services": set(services),
                "event_ids": set(eids),
            })
            continue

        prev = groups[-1]
        # Only merge strictly contiguous windows so duration matches summed window metrics
        is_adjacent = abs((w_start - prev["end"]).total_seconds()) <= 1.0
        shares_signature = bool(services & prev["services"]) or bool(eids & prev["event_ids"]) or (not services and not prev["services"])

        if is_adjacent and shares_signature:
            prev["end"] = w_end
            prev["rows"].append(row)
            prev["services"].update(services)
            prev["event_ids"].update(eids)
        else:
            groups.append({
                "start": w_start,
                "end": w_end,
                "rows": [row],
                "services": set(services),
                "event_ids": set(eids),
            })

    return groups
