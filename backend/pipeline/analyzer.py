"""
End-to-End Log Analysis Pipeline.
Orchestrates:
1. Parsing raw log file -> DataFrame
2. Template mining with Drain3
3. Time-window feature extraction
4. Ensemble anomaly detection (Rule + Z-score + Isolation Forest)
5. LLM-based root-cause diagnosis for flagged incidents
6. Exporting complete, structured analysis report (JSON & Python dict)
"""

import json
from datetime import datetime
from pathlib import Path
from typing import Dict, Any, Optional, Union
import pandas as pd

from backend.pipeline.parser import parse_log_file
from backend.pipeline.preprocessing import LogTemplateExtractor
from backend.pipeline.feature_extraction import extract_window_features
from backend.detectors.ensemble import EnsembleDetector
from backend.llm.context_builder import build_anomaly_contexts
from backend.llm.client import LLMAnalyzer
from backend.llm.sanitizer import sanitize_logs


class LogAnalysisPipeline:
    """Complete log analysis orchestrator."""

    def __init__(
        self,
        window_size: str = "1min",
        rare_threshold: float = 0.05,
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
    ):
        self.window_size = window_size
        self.extractor = LogTemplateExtractor(rare_threshold=rare_threshold)
        self.detector = EnsembleDetector()
        self.llm_analyzer = LLMAnalyzer(provider=llm_provider, api_key=llm_api_key)

    def analyze_file(
        self,
        file_path: Union[str, Path],
        output_json_path: Optional[Union[str, Path]] = None,
        baseline_bundle: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Run end-to-end analysis on an uploaded log file.
        Returns complete analysis report dictionary and optionally saves to JSON.
        """
        path = Path(file_path)
        start_time = datetime.now()

        # Step 1: Parse logs
        df_raw = parse_log_file(path)
        total_logs = len(df_raw)
        parsing_quality = df_raw.attrs.get("parsing_quality", {})

        if total_logs == 0:
            return {
                "file_info": {
                    "file_name": path.name,
                    "file_size_kb": round(path.stat().st_size / 1024, 2) if path.exists() else 0,
                    "analyzed_at": datetime.now().isoformat(),
                    "duration_seconds": 0.0,
                },
                "parsing_quality": parsing_quality,
                "summary": {
                    "total_logs": 0,
                    "total_windows": 0,
                    "flagged_windows": 0,
                    "critical_incidents": 0,
                    "total_incidents": 0,
                    "severity_distribution": {"CRITICAL": 0, "ERROR": 0, "WARNING": 0, "INFO": 0, "DEBUG": 0},
                },
                "incidents": [],
                "timeline": [],
                "top_templates": [],
            }

        # Step 2: Extract templates and flag rare events
        known_templates = None
        if baseline_bundle is not None:
            extractor = baseline_bundle["extractor"]
            detector = baseline_bundle["detector"]
            known_templates = baseline_bundle.get("known_templates")
            df_templated = extractor.transform(df_raw)
            template_catalog = extractor.get_template_catalog(use_last_transform=True)
            analysis_mode = "baseline"
            baseline_id = baseline_bundle.get("baseline_id")
        else:
            df_templated = self.extractor.fit_transform(df_raw)
            template_catalog = self.extractor.get_template_catalog()
            detector = self.detector
            analysis_mode = "retrospective"
            baseline_id = None

        # Step 3: Extract time-window features (retain empty gaps when bounded)
        feature_df = extract_window_features(
            df_templated,
            window_size=self.window_size,
            keep_empty_windows=True,
            known_templates=known_templates,
        )

        # Step 4: Run ensemble anomaly detection
        detected_df = detector.detect(feature_df)

        # Step 5: Compile anomalous contexts and query LLM
        anomaly_contexts = build_anomaly_contexts(
            df_templated,
            detected_df,
            window_size=self.window_size,
        )
        incidents = []
        total_llm_chars = 0
        total_pii_redacted = 0

        for ctx in anomaly_contexts:
            total_pii_redacted += ctx.redaction_count
            total_llm_chars += sum(len(line) for line in ctx.sample_raw_logs) + len(ctx.detector_summary) + 250

            llm_result = self.llm_analyzer.analyze(ctx)
            incidents.append({
                "incident_id": ctx.incident_id,
                "time_window": ctx.time_window,
                "duration_label": ctx.duration_label,
                "window_count": ctx.window_count,
                "title": llm_result.title,
                "severity": llm_result.severity,
                "detector_severity": ctx.severity_hint,
                "confidence": llm_result.confidence,
                "diagnosis_source": llm_result.diagnosis_source,
                "fallback_reason": llm_result.fallback_reason,
                "probable_root_cause": llm_result.probable_root_cause,
                "explanation": llm_result.explanation,
                "observed_symptoms": llm_result.observed_symptoms,
                "alternative_causes": llm_result.alternative_causes,
                "supporting_evidence_ids": llm_result.supporting_evidence_ids,
                "affected_services": llm_result.affected_services or ctx.affected_services,
                "missing_information": llm_result.missing_information,
                "recommended_actions": llm_result.recommended_actions,
                "metrics": {
                    "total_logs": ctx.total_logs,
                    "error_count": ctx.error_count,
                    "critical_count": ctx.critical_count,
                    "warning_count": ctx.warning_count,
                    "baseline_error_rate": ctx.baseline_error_rate,
                    "observed_error_rate": ctx.observed_error_rate,
                },
                "detector_triggers": ctx.detector_summary,
                "sample_logs": ctx.sample_raw_logs,
            })

        # Calculate high-level summary statistics safely
        level_counts = df_raw["level"].value_counts().to_dict()
        flagged_windows_count = int(detected_df["is_anomaly"].sum()) if (not detected_df.empty and "is_anomaly" in detected_df.columns) else 0
        critical_incidents_count = sum(1 for inc in incidents if inc["severity"] == "critical")

        timeline = []
        if not detected_df.empty:
            for _, row in detected_df.iterrows():
                timeline.append({
                    "window": str(row.get("window_start", "")),
                    "total_logs": int(row.get("total_logs", 0)),
                    "errors": int(row.get("error_count", 0)),
                    "criticals": int(row.get("critical_count", 0)),
                    "warnings": int(row.get("warning_count", 0)),
                    "rare_events": int(row.get("rare_events", 0)),
                    "error_ratio": float(row.get("error_ratio", 0.0)),
                    "is_anomaly": bool(row.get("is_anomaly", False)),
                    "severity": str(row.get("severity", "NORMAL")),
                    "detector_votes": int(row.get("detector_votes", 0)),
                    "rule_anomaly": bool(row.get("rule_anomaly", False)),
                    "zscore_anomaly": bool(row.get("zscore_anomaly", False)),
                    "iforest_anomaly": bool(row.get("iforest_anomaly", False)),
                    "max_zscore": float(row.get("max_zscore", 0.0)),
                    "iforest_score": float(row.get("iforest_score", 0.0)),
                })

        # Service / component breakdown
        component_stats = []
        if not df_templated.empty and "component" in df_templated.columns:
            comp_grouped = (
                df_templated.assign(
                    is_crit=(df_templated["level"] == "CRITICAL").astype(int),
                    is_err=(df_templated["level"] == "ERROR").astype(int),
                    is_warn=(df_templated["level"] == "WARNING").astype(int),
                    is_info=(df_templated["level"] == "INFO").astype(int),
                )
                .groupby("component", as_index=False)
                .agg(
                    total=("message", "count"),
                    critical=("is_crit", "sum"),
                    error=("is_err", "sum"),
                    warning=("is_warn", "sum"),
                    info=("is_info", "sum"),
                )
            )
            comp_grouped["issues"] = comp_grouped["critical"] + comp_grouped["error"]
            comp_grouped = comp_grouped.sort_values(
                by=["issues", "total"], ascending=[False, False]
            ).head(10)
            for _, crow in comp_grouped.iterrows():
                component_stats.append({
                    "component": str(crow["component"]),
                    "total": int(crow["total"]),
                    "critical": int(crow["critical"]),
                    "error": int(crow["error"]),
                    "warning": int(crow["warning"]),
                    "info": int(crow["info"]),
                })

        # Sampled / prioritized logs for interactive Log Explorer (max 500 rows)
        max_explorer_logs = 500
        if len(df_templated) <= max_explorer_logs:
            explorer_df = df_templated
        else:
            severe_df = df_templated[df_templated["level"].isin(["CRITICAL", "ERROR", "WARNING"])]
            if len(severe_df) >= max_explorer_logs:
                explorer_df = severe_df.head(max_explorer_logs)
            else:
                remaining = max_explorer_logs - len(severe_df)
                normal_df = df_templated[~df_templated["level"].isin(["CRITICAL", "ERROR", "WARNING"])].head(remaining)
                explorer_df = pd.concat([severe_df, normal_df]).sort_values(by="timestamp")

        logs_preview = []
        for _, lrow in explorer_df.iterrows():
            ts_val = lrow.get("timestamp")
            ts_str = ts_val.strftime("%Y-%m-%d %H:%M:%S") if hasattr(ts_val, "strftime") else str(ts_val)
            logs_preview.append({
                "timestamp": ts_str,
                "level": str(lrow.get("level", "INFO")),
                "component": str(lrow.get("component", "system")),
                "event_id": str(lrow.get("event_id", "")),
                "is_rare": bool(lrow.get("is_rare_event", False)),
                "message": str(lrow.get("message", "")),
            })

        duration_sec = round((datetime.now() - start_time).total_seconds(), 2)

        raw_chars = int(df_raw["raw"].astype(str).str.len().sum()) if "raw" in df_raw.columns else 0
        est_raw_tokens = max(raw_chars // 4, 1)
        est_llm_tokens = total_llm_chars // 4
        tokens_saved_pct = round(max(0.0, (1.0 - (est_llm_tokens / est_raw_tokens)) * 100.0), 1)

        report = {
            "file_info": {
                "file_name": path.name,
                "file_size_kb": round(path.stat().st_size / 1024, 2),
                "analyzed_at": datetime.now().isoformat(),
                "duration_seconds": duration_sec,
                "analysis_mode": analysis_mode,
                "baseline_id": baseline_id,
            },
            "parsing_quality": parsing_quality,
            "llm_telemetry": {
                "estimated_raw_tokens": est_raw_tokens,
                "estimated_llm_tokens": est_llm_tokens,
                "tokens_saved_pct": tokens_saved_pct,
                "pii_redacted_count": total_pii_redacted,
            },
            "summary": {
                "total_logs": total_logs,
                "total_windows": len(detected_df),
                "flagged_windows": flagged_windows_count,
                "critical_incidents": critical_incidents_count,
                "total_incidents": len(incidents),
                "severity_distribution": {
                    "CRITICAL": int(level_counts.get("CRITICAL", 0)),
                    "ERROR": int(level_counts.get("ERROR", 0)),
                    "WARNING": int(level_counts.get("WARNING", 0)),
                    "INFO": int(level_counts.get("INFO", 0)),
                    "DEBUG": int(level_counts.get("DEBUG", 0)),
                    "UNKNOWN": int(level_counts.get("UNKNOWN", 0)),
                },
            },
            "incidents": incidents,
            "timeline": timeline,
            "component_stats": component_stats,
            "logs": logs_preview,
            "top_templates": template_catalog.head(10).to_dict(orient="records"),
            "all_templates": template_catalog.to_dict(orient="records"),
        }

        if output_json_path:
            out_p = Path(output_json_path)
            out_p.parent.mkdir(parents=True, exist_ok=True)
            with open(out_p, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)

        return report
