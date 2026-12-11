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

Evaluated against **independent ground truth** (zero rule-derived labels and zero train/test preprocessing leakage):
- **Synthetic Dataset:** `sample_logs/production_server_large.log` (5,000 logs, 63 1-minute windows) evaluated against the independent injected failure manifest `sample_logs/production_server_ground_truth.json` (10 anomalous, 53 normal windows).
- **Real-World Dataset:** `sample_logs/BGL_2k.log` (2,000 logs) evaluated against independent per-line BGL alert tags (`-` = normal vs alert tag != `-` = anomalous).

| Model / Approach | Precision | Recall | F1-Score | FPR | Latency | TP | FP | FN | TN |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Rule-Based (Baseline)** | 0.2500 | 0.7000 | 0.3684 | 39.6% | 5.08 ms | 7 | 21 | 3 | 32 |
| **Z-Score (Statistical)** | 1.0000 | 0.7000 | 0.8235 | 0.0% | 2.88 ms | 7 | 0 | 3 | 53 |
| **Isolation Forest (All Features)** | 1.0000 | 0.1000 | 0.1818 | 0.0% | 201.56 ms | 1 | 0 | 9 | 53 |
| **Isolation Forest (No Drain3 Ablation)** | 1.0000 | 0.1000 | 0.1818 | 0.0% | 225.43 ms | 1 | 0 | 9 | 53 |
| **Consensus Ensemble (2-of-3 / Crit)** | 1.0000 | 0.7000 | 0.8235 | 0.0% | 313.72 ms | 7 | 0 | 3 | 53 |
| **Weighted Ensemble (0.25/0.25/0.50 ≥ 0.70)** | 1.0000 | 0.4000 | 0.5714 | 0.0% | 348.55 ms | 4 | 0 | 6 | 53 |
| **Zero-Leakage Baseline Ensemble (Test Split)** | 1.0000 | 0.5714 | 0.7273 | 0.0% | 387.05 ms | 4 | 0 | 3 | 32 |
| **Hybrid Consensus on Real `BGL_2k.log`** | 0.4325 | 1.0000 | 0.6039 | 13.1% | 1889.52 ms | 125 | 164 | 0 | 1091 |

> **Why Recall = 0.70 on `production_server_large.log`:** The 3 missed windows (`FN = 3`) are the `memory_gc_strain` intervals (minutes 27–29), which log `WARN`/`INFO` messages without `ERROR` or `CRITICAL` events — demonstrating a realistic boundary between error-centric detectors and resource-warning telemetry.

Full confusion matrix and Drain3 ablation results are stored in [evaluation_results/benchmark_summary.md](evaluation_results/benchmark_summary.md) and viewable live in the app's **Benchmarks** tab.

---

## 3. Core Capabilities & Deliverables

- **Multi-Format Parsing & Quality Report**: Standard app logs, HDFS, BGL (normal & anomalous), Apache/Nginx, Syslog, JSON-lines, CSV, and multiline stack-trace grouping with `parse_success_rate`, `detected_format`, `missing_timestamps`, and `unknown_severity`.
- **Retrospective & Baseline-Trained ML Modes**: Fit and persist healthy baselines via `joblib` (`POST /api/baselines`) and evaluate unseen logs against them.
- **Incident Correlation & Grounded Diagnosis**: Merges contiguous anomalous windows into single correlated incidents with `[log_id]` evidence tags, `diagnosis_source`, response caching, and interactive **Ask AI** follow-up Q&A.
- **Before / After Deployment Comparison**: Compares complete template catalogs, normalized error rates, errors per window, and incident deltas (`POST /api/compare`).
- **Historical Log Replay**: Plays back uploaded logs chronologically at `1×`–`10×` speed with heuristic sliding-window alerts.
- **Privacy & Export**: Redacts emails, Bearer/JWT tokens, and secret key-value pairs before LLM calls, exports ReportLab PDFs (sample: [evaluation_results/anomaly_report_REP-1c5519f2.pdf](evaluation_results/anomaly_report_REP-1c5519f2.pdf)), and supports report deletion.
- **Project Report & Presentation**:
  - [Atlas_Minor_Project_Report.pdf](Atlas_Minor_Project_Report.pdf)
  - [Atlas_Minor_Project_Presentation.pptx](Atlas_Minor_Project_Presentation.pptx)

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
