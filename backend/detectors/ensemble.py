"""
Ensemble Anomaly Detector.
Combines Rule-based, Z-Score, and Isolation Forest detections.
Supports both consensus voting (default) and weighted voting strategies.
"""

from typing import Dict, List
import pandas as pd
from backend.detectors.rule_based import RuleBasedDetector
from backend.detectors.zscore import ZScoreDetector
from backend.detectors.isolation_forest import IsolationForestDetector


class EnsembleDetector:
    """
    Ensemble detection pipeline:
    - Runs RuleBasedDetector, ZScoreDetector, and IsolationForestDetector.
    - Modes:
        - 'consensus' (default): Anomalous when >= 2 models agree OR critical_count > 0.
        - 'weighted': Computes weighted agreement score (default 0.30/0.30/0.40 >= 0.60) OR critical_count > 0.
    """

    def __init__(
        self,
        rule_detector: RuleBasedDetector = None,
        zscore_detector: ZScoreDetector = None,
        iforest_detector: IsolationForestDetector = None,
        strategy: str = "consensus",
        weights: Dict[str, float] = None,
        weighted_threshold: float = 0.60,
    ):
        self.rule_detector = rule_detector or RuleBasedDetector()
        self.zscore_detector = zscore_detector or ZScoreDetector()
        self.iforest_detector = iforest_detector or IsolationForestDetector()
        self.strategy = strategy
        self.weights = weights or {"rule": 0.30, "zscore": 0.30, "iforest": 0.40}
        self.weighted_threshold = weighted_threshold

    def fit(self, feature_df: pd.DataFrame) -> "EnsembleDetector":
        """Fit statistical and ML detectors on healthy baseline windows."""
        self.zscore_detector.fit(feature_df)
        self.iforest_detector.fit(feature_df)
        return self

    def detect(self, feature_df: pd.DataFrame) -> pd.DataFrame:
        """Runs all detectors and merges outputs into a unified verdict."""
        if feature_df.empty:
            return feature_df

        df = feature_df.copy()
        df = self.rule_detector.detect(df)
        df = self.zscore_detector.detect(df)
        df = self.iforest_detector.detect(df)

        is_anomalies: List[bool] = []
        severities: List[str] = []
        vote_counts: List[int] = []
        agreement_scores: List[float] = []
        summaries: List[str] = []

        for _, row in df.iterrows():
            r_vote = bool(row.get("rule_anomaly", False))
            z_vote = bool(row.get("zscore_anomaly", False))
            i_vote = bool(row.get("iforest_anomaly", False))
            votes = sum([r_vote, z_vote, i_vote])

            agreement = (
                (self.weights["rule"] if r_vote else 0.0)
                + (self.weights["zscore"] if z_vote else 0.0)
                + (self.weights["iforest"] if i_vote else 0.0)
            )
            agreement = round(agreement, 2)

            crit_count = row.get("critical_count", 0)
            err_count = row.get("error_count", 0)

            if self.strategy == "weighted":
                flagged = crit_count > 0 or agreement >= self.weighted_threshold
            else:
                flagged = crit_count > 0 or votes >= 2

            if crit_count > 0:
                severity = "CRITICAL"
                is_anom = True
            elif flagged:
                severity = "HIGH" if err_count >= 8 else "MEDIUM"
                is_anom = True
            elif votes == 1 or err_count > 0:
                severity = "LOW"
                is_anom = False
            else:
                severity = "NORMAL"
                is_anom = False

            active_reasons = []
            if row.get("rule_reason"):
                active_reasons.append(f"[Rule] {row['rule_reason']}")
            if row.get("zscore_reason"):
                active_reasons.append(f"[Z-Score] {row['zscore_reason']}")
            if row.get("iforest_reason"):
                active_reasons.append(f"[IsolationForest] {row['iforest_reason']}")

            is_anomalies.append(is_anom)
            severities.append(severity)
            vote_counts.append(votes)
            agreement_scores.append(agreement)
            summaries.append(" | ".join(active_reasons) if active_reasons else "Normal operations")

        df["is_anomaly"] = is_anomalies
        df["severity"] = severities
        df["detector_votes"] = vote_counts
        df["agreement_score"] = agreement_scores
        df["anomaly_summary"] = summaries

        return df
