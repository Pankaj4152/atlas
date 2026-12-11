"""
Before/After Deployment Comparison Service.
Compares two log files on normalized error/warning/critical rates,
flagged anomaly counts, affected services, and newly introduced Drain3 templates.
"""

from pathlib import Path
from typing import Any, Dict, List
from backend.pipeline.analyzer import LogAnalysisPipeline


def _rate_pct(count: int, total: int) -> float:
    return round((count / max(total, 1)) * 100.0, 2)


def compare_log_files(
    before_path: Path,
    after_path: Path,
    window_size: str = "1min",
) -> Dict[str, Any]:
    """Run analysis on before and after logs and compute deployment regression diff."""
    before_report = LogAnalysisPipeline(window_size=window_size).analyze_file(before_path)
    after_report = LogAnalysisPipeline(window_size=window_size).analyze_file(after_path)

    b_sum = before_report.get("summary", {})
    a_sum = after_report.get("summary", {})
    b_sev = b_sum.get("severity_distribution", {})
    a_sev = a_sum.get("severity_distribution", {})

    b_total = max(b_sum.get("total_logs", 0), 1)
    a_total = max(a_sum.get("total_logs", 0), 1)

    b_err_count = b_sev.get("ERROR", 0) + b_sev.get("CRITICAL", 0)
    a_err_count = a_sev.get("ERROR", 0) + a_sev.get("CRITICAL", 0)
    b_err_rate = _rate_pct(b_err_count, b_total)
    a_err_rate = _rate_pct(a_err_count, a_total)
    b_warn_rate = _rate_pct(b_sev.get("WARNING", 0), b_total)
    a_warn_rate = _rate_pct(a_sev.get("WARNING", 0), a_total)

    # Duration-normalized rates (errors/min)
    b_windows = max(b_sum.get("total_windows", 0), 1)
    a_windows = max(a_sum.get("total_windows", 0), 1)
    b_err_per_win = round(b_err_count / b_windows, 2)
    a_err_per_win = round(a_err_count / a_windows, 2)

    # Compare complete template catalogs instead of only top 10
    b_catalog = before_report.get("all_templates") or before_report.get("top_templates", [])
    a_catalog = after_report.get("all_templates") or after_report.get("top_templates", [])
    before_templates = {t["template"] for t in b_catalog}
    new_templates = [t for t in a_catalog if t["template"] not in before_templates]

    # Most impacted service in after-deployment report
    after_comps = after_report.get("component_stats", [])
    most_affected = after_comps[0]["component"] if after_comps else "None"

    err_delta = round(a_err_rate - b_err_rate, 2)
    incident_delta = a_sum.get("total_incidents", 0) - b_sum.get("total_incidents", 0)

    findings: List[str] = []
    if err_delta >= 2.0:
        findings.append(f"Error + critical rate increased by +{err_delta}% ({b_err_rate}% -> {a_err_rate}%).")
    elif err_delta < 0:
        findings.append(f"Error + critical rate improved by {err_delta}% ({b_err_rate}% -> {a_err_rate}%).")
    else:
        findings.append(f"Error + critical rate remained stable ({b_err_rate}% -> {a_err_rate}%).")

    findings.append(f"Normalized error velocity: {b_err_per_win} -> {a_err_per_win} errors/window.")
    if len(new_templates) > 0:
        findings.append(f"{len(new_templates)} new log template(s) observed after deployment across full catalog.")
    if incident_delta > 0:
        findings.append(f"{incident_delta} additional correlated incident(s) detected — possible deployment regression.")
    elif incident_delta == 0 and a_sum.get("total_incidents", 0) == 0:
        findings.append("No anomaly incidents detected in either baseline or post-deployment logs.")

    regression_risk = "high" if (err_delta >= 5.0 or incident_delta >= 2) else "medium" if (err_delta >= 2.0 or incident_delta > 0 or len(new_templates) >= 3) else "low"

    return {
        "window_size": window_size,
        "regression_risk": regression_risk,
        "before": {
            "filename": before_report.get("file_info", {}).get("file_name", before_path.name),
            "total_logs": b_sum.get("total_logs", 0),
            "total_windows": b_windows,
            "error_rate_pct": b_err_rate,
            "errors_per_window": b_err_per_win,
            "warning_rate_pct": b_warn_rate,
            "flagged_windows": b_sum.get("flagged_windows", 0),
            "total_incidents": b_sum.get("total_incidents", 0),
            "critical_incidents": b_sum.get("critical_incidents", 0),
            "unique_top_templates": len(before_templates),
        },
        "after": {
            "filename": after_report.get("file_info", {}).get("file_name", after_path.name),
            "total_logs": a_sum.get("total_logs", 0),
            "total_windows": a_windows,
            "error_rate_pct": a_err_rate,
            "errors_per_window": a_err_per_win,
            "warning_rate_pct": a_warn_rate,
            "flagged_windows": a_sum.get("flagged_windows", 0),
            "total_incidents": a_sum.get("total_incidents", 0),
            "critical_incidents": a_sum.get("critical_incidents", 0),
            "unique_top_templates": len(a_catalog),
        },
        "delta": {
            "error_rate_pct": err_delta,
            "warning_rate_pct": round(a_warn_rate - b_warn_rate, 2),
            "incidents": incident_delta,
            "new_templates_count": len(new_templates),
            "most_affected_service": most_affected,
        },
        "new_templates": new_templates[:10],
        "findings": findings,
    }
