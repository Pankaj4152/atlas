import pytest
from pathlib import Path
from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


def test_root_endpoint():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "online"


def test_upload_and_analyze_flow():
    sample_file_path = Path("sample_logs/sample_server.log")

    # 1. Test Upload
    with open(sample_file_path, "rb") as f:
        response = client.post(
            "/api/upload",
            files={"file": ("sample_server.log", f, "text/plain")}
        )
    assert response.status_code == 200
    upload_data = response.json()
    assert upload_data["status"] == "success"
    file_id = upload_data["file"]["file_id"]

    # 2. Test Analyze
    resp_analyze = client.post(f"/api/analyze/{file_id}")
    assert resp_analyze.status_code == 200
    res = resp_analyze.json()
    assert res["status"] == "success"
    assert "report_id" in res
    report_id = res["report_id"]

    # 3. Test Get Reports list
    resp_list = client.get("/api/reports")
    assert resp_list.status_code == 200
    assert any(r["id"] == report_id for r in resp_list.json()["reports"])

    # 4. Test Get Report Details
    resp_detail = client.get(f"/api/reports/{report_id}")
    assert resp_detail.status_code == 200
    report_obj = resp_detail.json()
    assert report_obj["id"] == report_id
    assert len(report_obj["report_data"]["incidents"]) >= 1

    # 5. Test Download PDF
    resp_pdf = client.get(f"/api/reports/{report_id}/pdf")
    assert resp_pdf.status_code == 200
    assert resp_pdf.headers["content-type"] == "application/pdf"
    assert len(resp_pdf.content) > 1000  # PDF generated with valid binary data

    # 6. Test Log Replay endpoint
    resp_replay = client.get(f"/api/replay/{file_id}")
    assert resp_replay.status_code == 200
    replay_data = resp_replay.json()
    assert replay_data["total"] == 35
    assert len(replay_data["events"]) == 35
    assert "event_id" in replay_data["events"][0]

    # 7. Test Ask AI follow-up endpoint
    inc_id = report_obj["report_data"]["incidents"][0]["incident_id"]
    resp_ask = client.post(
        f"/api/reports/{report_id}/incidents/{inc_id}/ask",
        json={"question": "How do I fix this?"},
    )
    assert resp_ask.status_code == 200
    ask_data = resp_ask.json()
    assert ask_data["incident_id"] == inc_id
    assert ask_data["provider"] in ("gemini", "openai", "fallback")
    assert len(ask_data["answer"]) > 10

    # 7b. Test paginated log search endpoint
    resp_logs = client.get(f"/api/reports/{report_id}/logs?level=CRITICAL&limit=5&offset=0")
    assert resp_logs.status_code == 200
    logs_payload = resp_logs.json()
    assert logs_payload["total"] >= 3
    assert all(l["level"] == "CRITICAL" for l in logs_payload["logs"])

    # 8. Test invalid window_size validation
    resp_bad_win = client.post(f"/api/analyze/{file_id}?window_size=invalid")
    assert resp_bad_win.status_code == 400

    # 9. Test baseline model creation, listing, and baseline-mode analysis
    resp_base = client.post(
        "/api/baselines",
        json={"file_id": file_id, "name": "test-baseline", "window_size": "1min"},
    )
    assert resp_base.status_code == 200
    baseline_id = resp_base.json()["baseline"]["baseline_id"]

    resp_list_base = client.get("/api/baselines")
    assert resp_list_base.status_code == 200
    assert any(b["baseline_id"] == baseline_id for b in resp_list_base.json()["baselines"])

    resp_base_analyze = client.post(f"/api/analyze/{file_id}?baseline_id={baseline_id}")
    assert resp_base_analyze.status_code == 200
    assert resp_base_analyze.json()["report"]["file_info"]["analysis_mode"] == "baseline"

    # 10. Test before/after comparison endpoint
    resp_cmp = client.post(
        "/api/compare",
        json={"before_file_id": file_id, "after_file_id": file_id, "window_size": "1min"},
    )
    assert resp_cmp.status_code == 200
    cmp_data = resp_cmp.json()
    assert cmp_data["regression_risk"] == "low"
    assert cmp_data["delta"]["error_rate_pct"] == 0.0

    # 11. Test benchmarks endpoint
    resp_bench = client.get("/api/benchmarks")
    assert resp_bench.status_code == 200
    assert "metrics" in resp_bench.json()

    # 12. Test report deletion
    resp_del = client.delete(f"/api/reports/{report_id}")
    assert resp_del.status_code == 200
    assert client.get(f"/api/reports/{report_id}").status_code == 404
