import pytest
from pathlib import Path
from backend.pipeline.parser import parse_log_file
from backend.pipeline.preprocessing import LogTemplateExtractor
from backend.pipeline.feature_extraction import extract_window_features
from backend.detectors.ensemble import EnsembleDetector
from backend.llm.context_builder import build_anomaly_contexts
from backend.llm.client import LLMAnalyzer
from backend.llm.sanitizer import sanitize_log_line, sanitize_logs
from backend.llm.schemas import AnomalyContext, LLMAnalysisResult


def test_build_anomaly_contexts():
    sample_file = Path("sample_logs/sample_server.log")
    df = parse_log_file(sample_file)
    extractor = LogTemplateExtractor()
    df_processed = extractor.fit_transform(df)
    features = extract_window_features(df_processed, window_size="1min")
    detector = EnsembleDetector()
    detected = detector.detect(features)

    contexts = build_anomaly_contexts(df_processed, detected)

    assert len(contexts) >= 1
    ctx = contexts[0]
    assert isinstance(ctx, AnomalyContext)
    assert ctx.error_count > 0 or ctx.critical_count > 0
    assert len(ctx.sample_raw_logs) > 0


def test_llm_analyzer_fallback():
    ctx = AnomalyContext(
        incident_id="INC-001",
        time_window="2026-11-18 10:03:00 to 10:04:00",
        severity_hint="critical",
        total_logs=13,
        error_count=7,
        critical_count=3,
        warning_count=1,
        detector_summary="Spike in errors and critical logs",
        top_templates=["Connection timeout to database server <*> after <*>"],
        sample_raw_logs=[
            "2026-11-18 10:03:02 ERROR [db] Connection pool exhausted: active=20, max=20, pending=15",
            "2026-11-18 10:03:03 ERROR [api] Connection timeout to database server 10.0.0.5:5432 after 5000ms",
            "2026-11-18 10:03:10 CRITICAL [system] Service worker thread #3 crashed: unhandled DBConnectionError",
        ],
    )

    analyzer = LLMAnalyzer(provider="fallback")
    result = analyzer.analyze(ctx)

    assert isinstance(result, LLMAnalysisResult)
    assert result.severity == "critical"
    assert "Database Connection Pool" in result.title or "Database" in result.title
    assert len(result.recommended_actions) >= 3
    assert result.confidence in ["high", "medium", "low"]


def test_pii_sanitizer():
    raw = "User alice@example.com failed auth with Bearer secretToken123 and password=myPass!99"
    cleaned, count = sanitize_log_line(raw)
    assert "alice@example.com" not in cleaned
    assert "secretToken123" not in cleaned
    assert "myPass!99" not in cleaned
    assert "<REDACTED_EMAIL>" in cleaned
    assert "<REDACTED_TOKEN>" in cleaned
    assert "<REDACTED_SECRET>" in cleaned
    assert count == 3


def test_ask_followup_fallback():
    analyzer = LLMAnalyzer(provider="fallback")
    incident = {
        "incident_id": "INC-001",
        "title": "Database Connection Pool Exhaustion",
        "severity": "critical",
        "time_window": "10:03:00 to 10:04:00",
        "probable_root_cause": "Pool saturated.",
        "explanation": "Connections exhausted.",
        "recommended_actions": ["Increase max_connections", "Audit leaks"],
        "detector_triggers": "[Rule] Critical errors observed (3)",
        "sample_logs": ["ERROR Connection pool exhausted"],
    }
    ans, src, _ = analyzer.ask_followup(incident, "How do I fix this?")
    assert src == "fallback"
    assert "Increase max_connections" in ans


def test_validate_evidence_strips_hallucinated_ids():
    analyzer = LLMAnalyzer(provider="fallback")
    ctx = AnomalyContext(
        incident_id="INC-001",
        time_window="10:00:00 to 10:01:00",
        severity_hint="high",
        total_logs=5,
        error_count=2,
        critical_count=0,
        warning_count=0,
        detector_summary="Spike",
        top_templates=[],
        sample_raw_logs=["[L00001] ERROR timeout"],
        evidence_ids=["L00001"],
    )
    res = LLMAnalysisResult(
        title="Timeout",
        severity="high",
        probable_root_cause="Timeout",
        confidence="medium",
        explanation="Timeout",
        recommended_actions=["Check network"],
        supporting_evidence_ids=["L00001", "L99999_FAKE"],
    )
    validated = analyzer._validate_evidence(res, ctx)
    assert validated.supporting_evidence_ids == ["L00001"]

    ans, src, reason = analyzer.ask_followup(
        {"incident_id": "INC-001", "title": "Timeout", "recommended_actions": ["Check network"]},
        "How do I fix this?",
    )
    assert src == "fallback"
    assert reason is not None
    assert "Check network" in ans


def test_correlator_merges_adjacent_windows(tmp_path):
    from backend.pipeline.analyzer import LogAnalysisPipeline

    log_file = tmp_path / "outage.log"
    # 2 consecutive minutes (10:02 and 10:03) with db pool errors + 10:00-10:01 healthy
    log_file.write_text(
        "2026-11-18 10:00:01 INFO [api] Request ok\n"
        "2026-11-18 10:01:01 INFO [api] Request ok\n"
        "2026-11-18 10:02:10 CRITICAL [db] Connection pool exhausted\n"
        "2026-11-18 10:03:10 CRITICAL [db] Connection pool exhausted\n"
        "2026-11-18 10:04:10 INFO [api] Recovered\n",
        encoding="utf-8",
    )
    report = LogAnalysisPipeline(window_size="1min").analyze_file(log_file)
    # 2 adjacent anomalous windows should correlate into 1 incident
    assert report["summary"]["flagged_windows"] == 2
    assert len(report["incidents"]) == 1
    assert report["incidents"][0]["window_count"] == 2
    assert "db" in report["incidents"][0]["affected_services"]
