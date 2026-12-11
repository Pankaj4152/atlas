import pytest
import pandas as pd
from pathlib import Path
from backend.pipeline.parser import parse_line, parse_log_file, normalize_level

def test_normalize_level():
    assert normalize_level("warn") == "WARNING"
    assert normalize_level("WARNING") == "WARNING"
    assert normalize_level("err") == "ERROR"
    assert normalize_level("error") == "ERROR"
    assert normalize_level("CRIT") == "CRITICAL"
    assert normalize_level("info") == "INFO"
    assert normalize_level(None) == "UNKNOWN"
    assert normalize_level("WEIRD_LVL") == "UNKNOWN"

def test_parse_line_standard():
    line = "2026-11-18 10:00:01 INFO [system] Server started"
    res = parse_line(line)
    assert res is not None
    assert str(res["timestamp"]).startswith("2026-11-18 10:00:01")
    assert res["level"] == "INFO"
    assert res["component"] == "system"
    assert res["message"] == "Server started"

def test_parse_sample_log_file():
    sample_file = Path("sample_logs/sample_server.log")
    df = parse_log_file(sample_file)
    assert not df.empty
    assert len(df) >= 20
    assert "timestamp" in df.columns
    assert "level" in df.columns
    assert "component" in df.columns
    assert "message" in df.columns
    
    # Check that levels are normalized
    levels = set(df["level"].unique())
    assert levels.issubset({"INFO", "WARNING", "ERROR", "CRITICAL"})
    
    # Check presence of critical logs from 10:03
    crit_count = (df["level"] == "CRITICAL").sum()
    assert crit_count >= 3
    assert df.attrs["parsing_quality"]["detected_format"] == "standard"
    assert df.attrs["parsing_quality"]["parse_success_rate"] == 100.0


def test_parse_bgl_normal_and_anomalous():
    normal = "- 1117838570 2005.06.03 R02-M1-N0-C:J12-U11 2005-06-03-15.42.50.675872 R02-M1-N0-C:J12-U11 RAS KERNEL INFO instruction cache parity error"
    anomalous = "APPREAD 1117869872 2005.06.04 R04-M1-N4-I:J18-U11 2005-06-04-00.24.32.432192 R04-M1-N4-I:J18-U11 RAS APP FATAL ciod: failed to read message"
    r1 = parse_line(normal)
    r2 = parse_line(anomalous)
    assert r1["source_format"] == "bgl" and r1["level"] == "INFO"
    assert r2["source_format"] == "bgl" and r2["level"] == "CRITICAL"
    assert r2["component"] == "APP"


def test_parse_apache_json_and_multiline(tmp_path):
    log_file = tmp_path / "mixed.log"
    log_file.write_text(
        '127.0.0.1 - frank [10/Oct/2026:13:55:36 +0000] "GET /api/orders HTTP/1.1" 502 512\n'
        '{"timestamp": "2026-10-10T13:55:40Z", "level": "ERROR", "service": "billing", "message": "Card declined"}\n'
        '    at com.atlas.Billing.charge(Billing.java:42)\n'
        'totally garbled line without structure\n',
        encoding="utf-8",
    )
    df = parse_log_file(log_file)
    # Multiline stack trace was grouped onto the JSON log line (3 records total, not 4)
    assert len(df) == 3
    assert df.iloc[0]["source_format"] == "apache_nginx" and df.iloc[0]["level"] == "ERROR"
    assert "Billing.java:42" in df.iloc[1]["message"]
    assert df.iloc[2]["parse_status"] == "unrecognized"
    assert df.iloc[2]["level"] == "UNKNOWN"
    pq = df.attrs["parsing_quality"]
    assert pq["total_records"] == 3
    assert pq["unrecognized_records"] == 1
    assert pq["unknown_severity"] == 1
