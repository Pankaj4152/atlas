"""
Context builder for LLM analysis.
Correlates adjacent anomalous windows into unified incidents, deduplicates repeated
messages, attaches before/during/after context with log evidence IDs, and sanitizes PII.
"""

from typing import List
import pandas as pd
from backend.incidents.correlator import correlate_anomalous_windows
from backend.llm.schemas import AnomalyContext
from backend.llm.sanitizer import sanitize_logs


def _format_evidence_lines(df_slice: pd.DataFrame, limit: int) -> tuple[List[str], List[str]]:
    """Deduplicate by template/message and prefix each line with its [log_id]."""
    seen_msgs = set()
    lines: List[str] = []
    ids: List[str] = []

    for _, r in df_slice.iterrows():
        msg_key = str(r.get("template") or r.get("message") or "")
        if msg_key in seen_msgs and len(lines) >= 3:
            continue
        seen_msgs.add(msg_key)

        lid = str(r.get("log_id") or "")
        raw_str = str(r.get("raw") or r.get("message") or "").splitlines()[0]
        lines.append(f"[{lid}] {raw_str}" if lid else raw_str)
        if lid:
            ids.append(lid)
        if len(lines) >= limit:
            break
    return lines, ids


def build_anomaly_contexts(
    df_raw: pd.DataFrame,
    detected_df: pd.DataFrame,
    max_sample_logs: int = 15,
    window_size: str = "1min",
) -> List[AnomalyContext]:
    """
    Correlate flagged windows into incidents and build structured, sanitized AnomalyContexts.
    """
    contexts: List[AnomalyContext] = []
    groups = correlate_anomalous_windows(df_raw, detected_df, window_size=window_size)
    if not groups:
        return contexts

    normal_windows = detected_df[~detected_df["is_anomaly"]]
    baseline_err_rate = float(normal_windows["error_ratio"].mean()) if (not normal_windows.empty and "error_ratio" in normal_windows.columns) else 0.0

    for grp in groups:
        win_start = grp["start"]
        win_end = grp["end"]
        rows = grp["rows"]

        mask = (df_raw["timestamp"] >= win_start) & (df_raw["timestamp"] < win_end)
        window_logs = df_raw[mask].copy()

        # Before & After surrounding context (unflagged boundary lines)
        before_logs = df_raw[df_raw["timestamp"] < win_start].tail(3)
        after_logs = df_raw[df_raw["timestamp"] >= win_end].head(2)
        before_lines, _ = _format_evidence_lines(before_logs, 3)
        after_lines, _ = _format_evidence_lines(after_logs, 2)
        surrounding_raw = [f"BEFORE: {l}" for l in before_lines] + [f"AFTER: {l}" for l in after_lines]

        severe_logs = window_logs[window_logs["level"].isin(["CRITICAL", "ERROR", "WARNING"])]
        target_logs = severe_logs if not severe_logs.empty else window_logs
        sample_lines, evidence_ids = _format_evidence_lines(target_logs, max_sample_logs)

        top_templates: List[str] = []
        if "template" in window_logs.columns:
            top_templates = window_logs["template"].value_counts().head(5).index.tolist()

        sanitized_logs, red_main = sanitize_logs(sample_lines)
        sanitized_surrounding, red_surr = sanitize_logs(surrounding_raw)
        sanitized_templates, red_tpl = sanitize_logs(top_templates)

        total_logs_sum = sum(int(r.get("total_logs", 0)) for r in rows)
        err_sum = sum(int(r.get("error_count", 0)) for r in rows)
        crit_sum = sum(int(r.get("critical_count", 0)) for r in rows)
        warn_sum = sum(int(r.get("warning_count", 0)) for r in rows)
        obs_err_rate = round((err_sum + crit_sum) / max(total_logs_sum, 1), 4)

        # Highest severity across correlated windows
        sev_rank = {"CRITICAL": 4, "HIGH": 3, "MEDIUM": 2, "LOW": 1, "NORMAL": 0}
        top_row = max(rows, key=lambda r: sev_rank.get(str(r.get("severity", "LOW")).upper(), 0))
        unique_triggers = list(dict.fromkeys(str(r.get("anomaly_summary", "")) for r in rows if r.get("anomaly_summary")))

        duration_sec = int((win_end - win_start).total_seconds())
        duration_label = f"{duration_sec // 60}min" if duration_sec >= 60 else f"{duration_sec}s"
        affected_services = sorted(s for s in grp["services"] if s and s != "unstructured")

        incident_id = f"INC-{len(contexts) + 1:03d}"
        time_str = f"{win_start.strftime('%Y-%m-%d %H:%M:%S')} to {win_end.strftime('%H:%M:%S')}"

        contexts.append(
            AnomalyContext(
                incident_id=incident_id,
                time_window=time_str,
                duration_label=duration_label,
                window_count=len(rows),
                severity_hint=str(top_row.get("severity", "HIGH")).lower(),
                total_logs=total_logs_sum or len(window_logs),
                error_count=err_sum,
                critical_count=crit_sum,
                warning_count=warn_sum,
                baseline_error_rate=round(baseline_err_rate, 4),
                observed_error_rate=obs_err_rate,
                affected_services=affected_services,
                detector_summary=" || ".join(unique_triggers[:3]),
                top_templates=sanitized_templates,
                sample_raw_logs=sanitized_logs,
                surrounding_context_logs=sanitized_surrounding,
                evidence_ids=evidence_ids,
                redaction_count=red_main + red_surr + red_tpl,
            )
        )

    return contexts
