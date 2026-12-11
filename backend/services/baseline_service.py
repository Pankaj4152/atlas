"""
Baseline Model Service.
Trains and persists a baseline bundle (Drain3 extractor, Z-Score stats,
Isolation Forest model) using joblib so unseen logs can be evaluated against
a known healthy baseline.
"""

import json
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional
import joblib

from backend.pipeline.parser import parse_log_file
from backend.pipeline.preprocessing import LogTemplateExtractor
from backend.pipeline.feature_extraction import extract_window_features
from backend.detectors.ensemble import EnsembleDetector

BASELINE_DIR = Path("data/baselines")


def create_baseline_model(
    file_path: Path,
    name: str,
    window_size: str = "1min",
    rare_threshold: float = 0.05,
    contamination: float = 0.05,
) -> Dict[str, Any]:
    """Train a baseline model bundle on a healthy log file and persist it via joblib."""
    BASELINE_DIR.mkdir(parents=True, exist_ok=True)
    df_raw = parse_log_file(file_path)
    if df_raw.empty:
        raise ValueError("Baseline log file contains no parsable log entries.")

    extractor = LogTemplateExtractor(rare_threshold=rare_threshold)
    df_templated = extractor.fit_transform(df_raw)
    feature_df = extract_window_features(df_templated, window_size=window_size)

    if len(feature_df) < 3:
        raise ValueError("Baseline requires at least 3 time windows to fit statistical and ML models.")

    detector = EnsembleDetector()
    detector.iforest_detector.contamination = contamination
    detector.fit(feature_df)

    baseline_id = f"BASE-{uuid.uuid4().hex[:8]}"
    bundle = {
        "baseline_id": baseline_id,
        "name": name,
        "source_filename": file_path.name,
        "window_size": window_size,
        "total_logs": len(df_raw),
        "total_windows": len(feature_df),
        "created_at": datetime.now().isoformat(),
        "extractor": extractor,
        "detector": detector,
        "known_templates": set(extractor.event_id_to_template.keys()),
    }

    joblib_path = BASELINE_DIR / f"{baseline_id}.joblib"
    joblib.dump(bundle, joblib_path)

    meta = {
        "baseline_id": baseline_id,
        "name": name,
        "source_filename": file_path.name,
        "window_size": window_size,
        "total_logs": len(df_raw),
        "total_windows": len(feature_df),
        "created_at": bundle["created_at"],
    }
    meta_path = BASELINE_DIR / f"{baseline_id}.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def load_baseline_bundle(baseline_id: str) -> Optional[Dict[str, Any]]:
    """Load a persisted baseline joblib bundle by ID."""
    path = BASELINE_DIR / f"{baseline_id}.joblib"
    if not path.exists():
        return None
    return joblib.load(path)


def list_baselines() -> List[Dict[str, Any]]:
    """List metadata of all saved baseline models."""
    if not BASELINE_DIR.exists():
        return []
    items: List[Dict[str, Any]] = []
    for meta_file in sorted(BASELINE_DIR.glob("BASE-*.json"), reverse=True):
        try:
            items.append(json.loads(meta_file.read_text(encoding="utf-8")))
        except Exception:
            continue
    return items
