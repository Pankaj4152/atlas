# Anomaly Detection in Servers Using Large Language Models (LLMs)

**Minor Project V1 — AI-Powered Server Log Analyzer & Diagnostic Console**  
**Student Name:** Pankaj Kumar Goyal  
**Roll Number:** 24UCSE40W2  

---

## 1. Project Overview & Architecture

Atlas ingests raw server log files (`.log`, `.txt`, `.csv`), parses multi-format telemetry into a normalized schema with parsing quality metrics, mines structural event templates using **Drain3**, extracts 16 numerical time-window features, detects anomalies with a **Rule-Based + Z-Score + Isolation Forest** ensemble, correlates adjacent anomalous windows into unified incidents, redacts PII/secrets, and generates grounded root-cause diagnoses via **Gemini / OpenAI** (with an offline heuristic fallback).

```
Log File (.log / .txt / .csv / HDFS / BGL / Apache / Nginx / JSON / Syslog)
   │
   ▼
[1. Multi-Format Parser]      Normalizes timestamps, severities (with UNKNOWN), multiline stack traces & parsing quality
   │
   ▼
[2. Drain3 Template Miner]    Masks <IP>, <UUID>, <DURATION>, <NUM>; propagates evolved templates & flags rare events
   │
   ▼
[3. Feature Extractor]        16 numerical features per window (volume, errors, entropy, affected services, retry loops, latency)
   │
   ▼
[4. Ensemble Detector]        Retrospective or Joblib-persisted Baseline mode (Rule + Z-Score + Isolation Forest)
   │
   ▼
[5. Incident Correlator]      Merges adjacent anomalous windows sharing affected services or error templates
   │
   ▼
[6. PII Sanitizer & LLM]      Redacts secrets/emails, adds before/after context & [log_id] evidence, runs Gemini/OpenAI/Fallback
   │
   ▼
[7. FastAPI + SQLite + UI]    Dashboard, Log Explorer, Replay, Before/After Compare, Benchmarks, Ask AI & ReportLab PDF
```

---

## 2. Quantitative Evaluation & Benchmark Results

Evaluated on `sample_logs/production_server_large.log` (5,000 logs, 63 1-minute windows). Ground truth is derived from injected failure intervals in the synthetic dataset; real-world generalization depends on independent labeled benchmarks (HDFS/BGL).

| Model / Approach | Precision | Recall | F1-Score | False Positive Rate | Latency |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Rule-Based (Baseline)** | 0.250 | 1.000 | 0.400 | 37.5% | 6.65 ms |
| **Z-Score (Statistical)** | 0.875 | 1.000 | 0.9333 | 1.8% | 3.78 ms |
| **Isolation Forest (All Features)** | 1.000 | 0.1429 | 0.250 | 0.0% | 457.03 ms |
| **Hybrid Consensus Ensemble** | 1.000 | 1.000 | 1.000 | 0.0% | 874.87 ms |
| **Baseline-Trained Ensemble (Last 60% Split)** | 0.800 | 1.000 | 0.8889 | 2.9% | 161.43 ms |

Full confusion matrix and Drain3 ablation results are stored in [evaluation_results/benchmark_summary.md](file:///d:/Pankaj/atlas/evaluation_results/benchmark_summary.md) and viewable live in the app's **Benchmarks** tab.

---

## 3. Core Capabilities

- **Multi-Format Parsing & Quality Report**: Standard app logs, HDFS, BGL (normal & anomalous), Apache/Nginx, Syslog, JSON-lines, CSV, and multiline stack-trace grouping with `parse_success_rate`, `detected_format`, `missing_timestamps`, and `unknown_severity`.
- **Retrospective & Baseline-Trained ML Modes**: Fit and persist healthy baselines via `joblib` (`POST /api/baselines`) and evaluate unseen logs against them.
- **Incident Correlation & Grounded Diagnosis**: Merges multi-minute outages into single correlated incidents with `[log_id]` evidence tags, `diagnosis_source`, response caching, and interactive **Ask AI** follow-up Q&A.
- **Before / After Deployment Comparison**: Compares normalized error rates, incident deltas, and newly introduced Drain3 templates (`POST /api/compare`).
- **Historical Log Replay**: Plays back uploaded logs chronologically at `1×`–`10×` speed with heuristic sliding-window alerts.
- **Privacy & Export**: Redacts emails, Bearer/JWT tokens, and secret key-value pairs before LLM calls, exports ReportLab PDFs, and supports report deletion.

---

## 4. Quick Start

### 1. Environment Configuration
Copy `.env.example` to `.env` and optionally set `GEMINI_API_KEY` or `OPENAI_API_KEY`. Without a key, Atlas automatically uses its grounded offline heuristic analyzer.

### 2. Backend Server
```powershell
pip install -r requirements.txt
uvicorn backend.main:app --reload --port 8000
```

### 3. Frontend Application
```powershell
cd frontend
npm install
npm run dev
```

### 4. Tests & Benchmarks
```powershell
python -m pytest tests/ -v
python -m notebooks.evaluate_models
```
