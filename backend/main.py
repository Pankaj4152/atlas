import os
import uuid
import shutil
from pathlib import Path
from typing import List, Optional
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend.database import (
    init_db,
    save_upload,
    get_upload,
    save_report,
    list_reports,
    get_report,
    delete_report,
)
from backend.pipeline.analyzer import LogAnalysisPipeline
from backend.pipeline.parser import parse_log_file
from backend.pipeline.preprocessing import LogTemplateExtractor
from backend.llm.client import LLMAnalyzer
from backend.services.baseline_service import (
    create_baseline_model,
    list_baselines,
    load_baseline_bundle,
)
from backend.services.comparison_service import compare_log_files
from backend.report_generator import generate_pdf_report

UPLOAD_DIR = Path("data/uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
ALLOWED_WINDOWS = {"30s", "1min", "5min", "10min", "15min"}

# Initialize SQLite database
init_db()

app = FastAPI(
    title="Atlas Server Log Analyzer API",
    description="Backend API for AI-powered server anomaly detection and root-cause analysis.",
    version="1.0.0",
)

# Enable CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {
        "service": "Atlas Server Log Analyzer",
        "status": "online",
        "version": "1.0.0",
    }


@app.post("/api/upload")
async def upload_log_file(file: UploadFile = File(...)):
    """Upload a .log, .txt, or .csv server log file."""
    safe_name = Path(file.filename or "upload.log").name
    allowed_extensions = {".log", ".txt", ".csv"}
    ext = Path(safe_name).suffix.lower()
    if ext not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Please upload .log, .txt, or .csv",
        )

    file_id = str(uuid.uuid4())[:8]
    saved_filename = f"{file_id}_{safe_name}"
    file_path = UPLOAD_DIR / saved_filename

    # Save to disk with size limit check
    total_bytes = 0
    with open(file_path, "wb") as buffer:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > MAX_UPLOAD_BYTES:
                buffer.close()
                file_path.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"File exceeds maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                )
            buffer.write(chunk)

    file_size_kb = round(total_bytes / 1024, 2)
    record = save_upload(
        file_id=file_id,
        original_filename=safe_name,
        stored_path=str(file_path),
        file_size_kb=file_size_kb,
    )

    return {
        "status": "success",
        "message": "File uploaded successfully.",
        "file": record,
    }


@app.post("/api/analyze/{file_id}")
async def analyze_uploaded_file(
    file_id: str,
    window_size: Optional[str] = "1min",
    baseline_id: Optional[str] = None,
):
    """Run full anomaly detection and LLM diagnostic pipeline on uploaded file."""
    if window_size not in ALLOWED_WINDOWS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid window_size '{window_size}'. Allowed: {sorted(ALLOWED_WINDOWS)}",
        )

    baseline_bundle = None
    if baseline_id:
        baseline_bundle = load_baseline_bundle(baseline_id)
        if not baseline_bundle:
            raise HTTPException(status_code=404, detail="Baseline ID not found.")
        window_size = baseline_bundle.get("window_size", window_size)

    upload_record = get_upload(file_id)
    if not upload_record:
        raise HTTPException(status_code=404, detail="Uploaded file ID not found.")

    file_path = Path(upload_record["stored_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Underlying log file missing from disk.")

    pipeline = LogAnalysisPipeline(window_size=window_size)
    report_data = pipeline.analyze_file(file_path, baseline_bundle=baseline_bundle)

    # Save completed report in database
    report_id = f"REP-{uuid.uuid4().hex[:8]}"
    save_report(
        report_id=report_id,
        upload_id=file_id,
        filename=upload_record["original_filename"],
        report_data=report_data,
    )

    return {
        "status": "success",
        "report_id": report_id,
        "report": report_data,
    }


@app.get("/api/reports")
async def get_all_reports():
    """Retrieve list of previous analysis reports."""
    reports = list_reports()
    return {"reports": reports}


@app.get("/api/reports/{report_id}")
async def get_report_by_id(report_id: str):
    """Retrieve full analysis report data for dashboard rendering."""
    record = get_report(report_id)
    if not record:
        raise HTTPException(status_code=404, detail="Report ID not found.")
    return record


@app.delete("/api/reports/{report_id}")
async def delete_report_by_id(report_id: str):
    """Delete a saved report from SQLite and clean up orphaned uploaded log files."""
    orphan_path = delete_report(report_id)
    if orphan_path is None:
        raise HTTPException(status_code=404, detail="Report ID not found.")
    if orphan_path:
        Path(orphan_path).unlink(missing_ok=True)
    return {"status": "success", "deleted_report_id": report_id}


@app.get("/api/reports/{report_id}/logs")
async def search_report_logs(
    report_id: str,
    q: str = "",
    level: str = "ALL",
    component: str = "ALL",
    rare_only: bool = False,
    limit: int = 100,
    offset: int = 0,
):
    """Server-side filtered and paginated log search for a stored report."""
    record = get_report(report_id)
    if not record:
        raise HTTPException(status_code=404, detail="Report ID not found.")

    logs = record["report_data"].get("logs", [])
    q_low = q.strip().lower()
    filtered = []
    for log in logs:
        if level != "ALL" and log.get("level") != level:
            continue
        if component != "ALL" and log.get("component") != component:
            continue
        if rare_only and not log.get("is_rare"):
            continue
        if q_low:
            hay = f"{log.get('message', '')} {log.get('component', '')} {log.get('event_id', '')}".lower()
            if q_low not in hay:
                continue
        filtered.append(log)

    safe_limit = min(max(limit, 1), 500)
    safe_offset = max(offset, 0)
    return {
        "total": len(filtered),
        "limit": safe_limit,
        "offset": safe_offset,
        "logs": filtered[safe_offset : safe_offset + safe_limit],
    }


@app.get("/api/reports/{report_id}/pdf")
async def download_report_pdf(report_id: str):
    """Generate and stream downloadable executive PDF report."""
    record = get_report(report_id)
    if not record:
        raise HTTPException(status_code=404, detail="Report ID not found.")

    report_data = record["report_data"]
    pdf_buffer = generate_pdf_report(report_data)

    fname = f"anomaly_report_{report_id}.pdf"
    return StreamingResponse(
        pdf_buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={fname}"},
    )


@app.get("/api/replay/{file_id}")
async def get_replay_events(file_id: str, limit: int = 1000):
    """Return chronological parsed & templated log events for live stream replay."""
    upload_record = get_upload(file_id)
    if not upload_record:
        raise HTTPException(status_code=404, detail="Uploaded file ID not found.")

    file_path = Path(upload_record["stored_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Underlying log file missing from disk.")

    df_raw = parse_log_file(file_path)
    if df_raw.empty:
        return {"filename": upload_record["original_filename"], "total": 0, "events": []}

    extractor = LogTemplateExtractor(rare_threshold=0.05)
    df_templated = extractor.fit_transform(df_raw).head(limit)

    events = []
    for _, row in df_templated.iterrows():
        ts_val = row.get("timestamp")
        ts_str = ts_val.strftime("%H:%M:%S") if hasattr(ts_val, "strftime") else str(ts_val)
        events.append({
            "timestamp": ts_str,
            "level": str(row.get("level", "INFO")),
            "component": str(row.get("component", "system")),
            "event_id": str(row.get("event_id", "")),
            "is_rare": bool(row.get("is_rare_event", False)),
            "message": str(row.get("message", "")),
        })

    return {
        "filename": upload_record["original_filename"],
        "total": len(df_raw),
        "events": events,
    }


class CreateBaselineRequest(BaseModel):
    file_id: str
    name: str
    window_size: str = "1min"


@app.post("/api/baselines")
async def create_baseline_endpoint(payload: CreateBaselineRequest):
    """Train and persist a healthy baseline model from an uploaded log file."""
    if payload.window_size not in ALLOWED_WINDOWS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid window_size '{payload.window_size}'. Allowed: {sorted(ALLOWED_WINDOWS)}",
        )
    upload_record = get_upload(payload.file_id)
    if not upload_record:
        raise HTTPException(status_code=404, detail="Uploaded file ID not found.")

    file_path = Path(upload_record["stored_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Underlying log file missing from disk.")

    try:
        meta = create_baseline_model(
            file_path=file_path,
            name=payload.name.strip() or upload_record["original_filename"],
            window_size=payload.window_size,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"status": "success", "baseline": meta}


@app.get("/api/baselines")
async def list_baselines_endpoint():
    """List saved baseline models."""
    return {"baselines": list_baselines()}


class CompareRequest(BaseModel):
    before_file_id: str
    after_file_id: str
    window_size: str = "1min"


@app.post("/api/compare")
async def compare_logs_endpoint(payload: CompareRequest):
    """Compare before-deployment and after-deployment log files for regressions."""
    if payload.window_size not in ALLOWED_WINDOWS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid window_size '{payload.window_size}'. Allowed: {sorted(ALLOWED_WINDOWS)}",
        )
    before_rec = get_upload(payload.before_file_id)
    after_rec = get_upload(payload.after_file_id)
    if not before_rec or not after_rec:
        raise HTTPException(status_code=404, detail="One or both uploaded file IDs were not found.")

    before_path = Path(before_rec["stored_path"])
    after_path = Path(after_rec["stored_path"])
    if not before_path.exists() or not after_path.exists():
        raise HTTPException(status_code=404, detail="Underlying log file missing from disk.")

    return compare_log_files(before_path, after_path, window_size=payload.window_size)


@app.get("/api/benchmarks")
async def get_benchmarks_endpoint():
    """Return quantitative evaluation metrics from evaluation_results/benchmark_metrics.csv."""
    import pandas as pd
    csv_path = Path("evaluation_results/benchmark_metrics.csv")
    if not csv_path.exists():
        return {"dataset": "production_server_large.log", "metrics": []}
    df = pd.read_csv(csv_path)
    return {
        "dataset": "production_server_large.log (5,000 logs, 63 windows)",
        "metrics": df.to_dict(orient="records"),
    }


class AskIncidentRequest(BaseModel):
    question: str


@app.post("/api/reports/{report_id}/incidents/{incident_id}/ask")
async def ask_incident_followup(report_id: str, incident_id: str, payload: AskIncidentRequest):
    """Answer a follow-up question about a specific incident."""
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    record = get_report(report_id)
    if not record:
        raise HTTPException(status_code=404, detail="Report ID not found.")

    incidents = record["report_data"].get("incidents", [])
    incident = next((inc for inc in incidents if inc.get("incident_id") == incident_id), None)
    if not incident:
        raise HTTPException(status_code=404, detail="Incident ID not found in report.")

    analyzer = LLMAnalyzer()
    answer, actual_source, fallback_reason = analyzer.ask_followup(incident, question)
    return {
        "incident_id": incident_id,
        "question": question,
        "answer": answer,
        "provider": actual_source,
        "fallback_reason": fallback_reason,
    }


# Serve React production build if available (single unified Render deployment)
FRONTEND_DIST = Path("frontend/dist")
if (FRONTEND_DIST / "assets").exists() and (FRONTEND_DIST / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}")
    async def serve_frontend(full_path: str):
        requested_file = FRONTEND_DIST / full_path
        if requested_file.is_file():
            return FileResponse(requested_file)
        # SPA Fallback to index.html
        return FileResponse(FRONTEND_DIST / "index.html")
else:
    @app.get("/")
    def read_root():
        return {
            "service": "Atlas Server Log Analyzer",
            "status": "online",
            "version": "1.0.0",
            "frontend": "Run 'cd frontend && npm run build' to bundle frontend with FastAPI.",
        }
