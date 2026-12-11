"""
Model Evaluation and Benchmarking Suite.
Evaluates detectors against INDEPENDENT ground truth (zero rule-derived labels
and zero train/test preprocessing leakage):
1. Synthetic production_server_large.log evaluated against production_server_ground_truth.json
   (generated independently from injected failure intervals).
2. Real LogHub BGL_2k.log evaluated against independent per-line BGL alert tags
   ('-' = normal vs alert tag != '-' = anomalous), aggregated by window.

Outputs structured CSV results and summary Markdown report.
"""

import json
import time
from pathlib import Path
import pandas as pd
from sklearn.metrics import precision_score, recall_score, f1_score, confusion_matrix

from backend.pipeline.parser import parse_log_file
from backend.pipeline.preprocessing import LogTemplateExtractor
from backend.pipeline.feature_extraction import extract_window_features
from backend.detectors.rule_based import RuleBasedDetector
from backend.detectors.zscore import ZScoreDetector
from backend.detectors.isolation_forest import IsolationForestDetector
from backend.detectors.ensemble import EnsembleDetector
from sample_logs.generate_large_log import generate_production_server_logs

NON_DRAIN_FEATURES = [
    "total_logs",
    "error_count",
    "warning_count",
    "critical_count",
    "error_ratio",
    "volume_change",
    "affected_services",
    "avg_latency_ms",
    "http_5xx_ratio",
    "is_inactive",
]


def _score_predictions(name: str, y_true, y_pred, elapsed_ms: float) -> dict:
    p = precision_score(y_true, y_pred, zero_division=0)
    r = recall_score(y_true, y_pred, zero_division=0)
    f1 = f1_score(y_true, y_pred, zero_division=0)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    tn, fp, fn, tp = cm.ravel()
    fpr = fp / max((fp + tn), 1)
    return {
        "Model": name,
        "Precision": round(float(p), 4),
        "Recall": round(float(r), 4),
        "F1-Score": round(float(f1), 4),
        "False Positive Rate": f"{fpr:.1%}",
        "Latency (ms)": round(elapsed_ms, 2),
        "TP": int(tp),
        "FP": int(fp),
        "FN": int(fn),
        "TN": int(tn),
    }


def _load_bgl_window_labels(bgl_path: Path, window_size: str = "1min") -> pd.Series:
    """
    Extract independent BGL ground-truth labels directly from raw BGL lines:
    lines starting with '-' are normal (0); lines starting with any alert tag (e.g. APPREAD) are anomalous (1).
    """
    df = parse_log_file(bgl_path)
    is_alert = df["raw"].astype(str).apply(lambda line: 0 if line.strip().startswith("-") else 1)
    df["bgl_alert"] = is_alert
    grouped = df.set_index("timestamp").resample(window_size)["bgl_alert"].max().dropna()
    return grouped.astype(int)


def run_evaluation_benchmark(
    log_file_path: str = "sample_logs/production_server_large.log",
    ground_truth_path: str = "sample_logs/production_server_ground_truth.json",
    bgl_file_path: str = "sample_logs/BGL_2k.log",
):
    path = Path(log_file_path)
    gt_path = Path(ground_truth_path)
    if not path.exists() or not gt_path.exists():
        generate_production_server_logs(output_path=str(path), ground_truth_path=str(gt_path))

    gt_data = json.loads(gt_path.read_text(encoding="utf-8"))
    anomalous_set = {item["window_start"] for item in gt_data["anomalous_windows"]}

    print(f"=== Independent Ground-Truth Benchmark: {path.name} ===")
    t0 = time.time()
    df_raw = parse_log_file(path)
    extractor = LogTemplateExtractor()
    df_templated = extractor.fit_transform(df_raw)
    feature_df = extract_window_features(df_templated, window_size="1min")
    print(f"Preprocessed {len(df_raw)} logs across {len(feature_df)} windows in {time.time() - t0:.2f}s")

    ground_truth = feature_df["window_start"].dt.strftime("%Y-%m-%d %H:%M:%S").isin(anomalous_set).astype(int)
    print(f"Independent Ground Truth: {int(ground_truth.sum())} Anomalous, {int((1 - ground_truth).sum())} Normal windows\n")

    models = [
        ("Rule-Based (Baseline)", RuleBasedDetector(error_threshold=5, error_ratio_threshold=0.3), "rule_anomaly"),
        ("Z-Score (Statistical)", ZScoreDetector(z_threshold=2.0), "zscore_anomaly"),
        ("Isolation Forest (All Features)", IsolationForestDetector(contamination=0.15, random_state=42), "iforest_anomaly"),
        ("Isolation Forest (No Drain3 Ablation)", IsolationForestDetector(contamination=0.15, random_state=42, feature_columns=NON_DRAIN_FEATURES), "iforest_anomaly"),
        ("Consensus Ensemble (2-of-3 / Crit)", EnsembleDetector(strategy="consensus"), "is_anomaly"),
        (
            "Weighted Ensemble (0.25/0.25/0.50 >= 0.70)",
            EnsembleDetector(strategy="weighted", weights={"rule": 0.25, "zscore": 0.25, "iforest": 0.50}, weighted_threshold=0.70),
            "is_anomaly",
        ),
    ]

    results = []
    for name, detector, pred_col in models:
        t_start = time.time()
        det_df = detector.detect(feature_df)
        elapsed_ms = (time.time() - t_start) * 1000
        results.append(_score_predictions(name, ground_truth, det_df[pred_col].astype(int), elapsed_ms))

    # Zero-Leakage Chronological Train/Test Baseline Split (split raw logs BEFORE Drain3 fitting!)
    split_time = df_raw["timestamp"].min() + pd.Timedelta(minutes=24)  # first 24 min train, remaining ~39 min test
    raw_train = df_raw[df_raw["timestamp"] < split_time].copy()
    raw_test = df_raw[df_raw["timestamp"] >= split_time].copy()

    # Keep only windows not in anomalous_set for healthy baseline fitting
    train_win_keys = raw_train["timestamp"].dt.floor("1min").dt.strftime("%Y-%m-%d %H:%M:%S")
    raw_train_healthy = raw_train[~train_win_keys.isin(anomalous_set)].copy()

    if len(raw_train_healthy) > 0 and len(raw_test) > 0:
        base_extractor = LogTemplateExtractor()
        train_templated = base_extractor.fit_transform(raw_train_healthy)
        train_feats = extract_window_features(train_templated, window_size="1min")

        baseline_ens = EnsembleDetector(strategy="consensus")
        baseline_ens.fit(train_feats)

        t_start = time.time()
        test_templated = base_extractor.transform(raw_test)
        test_feats = extract_window_features(
            test_templated,
            window_size="1min",
            known_templates=set(base_extractor.event_id_to_template.keys()),
        )
        test_det = baseline_ens.detect(test_feats)
        elapsed_ms = (time.time() - t_start) * 1000

        test_gt = test_feats["window_start"].dt.strftime("%Y-%m-%d %H:%M:%S").isin(anomalous_set).astype(int)
        results.append(
            _score_predictions(
                "Zero-Leakage Baseline Ensemble (Test Split)",
                test_gt,
                test_det["is_anomaly"].astype(int),
                elapsed_ms,
            )
        )

    # Real-World LogHub BGL_2k.log Benchmark (independent '-' vs alert tag labels)
    bgl_path = Path(bgl_file_path)
    if bgl_path.exists():
        bgl_df = parse_log_file(bgl_path)
        bgl_ext = LogTemplateExtractor()
        bgl_templated = bgl_ext.fit_transform(bgl_df)
        bgl_feats = extract_window_features(bgl_templated, window_size="1min")
        bgl_labels = _load_bgl_window_labels(bgl_path, window_size="1min")
        bgl_gt = bgl_feats["window_start"].map(bgl_labels).fillna(0).astype(int)

        t_start = time.time()
        bgl_det = EnsembleDetector(strategy="consensus").detect(bgl_feats)
        elapsed_ms = (time.time() - t_start) * 1000
        results.append(
            _score_predictions(
                "Hybrid Consensus on Real BGL_2k.log",
                bgl_gt,
                bgl_det["is_anomaly"].astype(int),
                elapsed_ms,
            )
        )

    eval_df = pd.DataFrame(results)

    csv_out = Path("evaluation_results/benchmark_metrics.csv")
    md_out = Path("evaluation_results/benchmark_summary.md")
    csv_out.parent.mkdir(parents=True, exist_ok=True)
    eval_df.to_csv(csv_out, index=False)

    md_content = f"""# Model Evaluation & Benchmark Summary
**Synthetic Dataset:** `{path.name}` ({len(df_raw)} logs, {len(feature_df)} time windows) using independent manifest `{gt_path.name}`
**Real-World Dataset:** `{bgl_path.name}` (2,000 logs) using independent per-line BGL alert tags
**Evaluated At:** {pd.Timestamp.now().strftime('%Y-%m-%d %H:%M:%S')}

## Quantitative Comparison Table (Independent Ground Truth & Confusion Counts)
{eval_df.to_markdown(index=False)}

## Methodology Notes
1. **Independent Labels (No Rule Leakage)**: Synthetic ground truth comes from the generator's injected failure manifest (`auth_bruteforce`, `memory_gc_strain`, `db_pool_exhaustion`), not from detector rules. BGL labels come directly from LogHub's `-` vs alert tag prefix.
2. **Zero-Leakage Baseline Split**: `LogTemplateExtractor` and `EnsembleDetector` are fitted strictly on healthy raw logs from the first 24 minutes before transforming and scoring the unseen test split.
3. **Weighted vs Consensus**: Weighting `0.25/0.25/0.50` (`threshold=0.70`) requires Isolation Forest agreement when no `CRITICAL` log is present, trading sensitivity on pure error-count spikes for multivariate confirmation.
"""
    md_out.write_text(md_content, encoding="utf-8")

    print(eval_df.to_string(index=False))
    print(f"\nSaved CSV: {csv_out}")
    print(f"Saved Report: {md_out}")
    return eval_df


if __name__ == "__main__":
    run_evaluation_benchmark()
