"""
Z-Score Statistical Anomaly Detector.
Supports both retrospective (fit+predict on same file) and baseline-trained detection.
Formula: Z = (x - mean) / std
"""

from typing import Dict, List
import numpy as np
import pandas as pd


class ZScoreDetector:
    """
    Statistical detector evaluating Z-scores across target metric columns.
    """

    def __init__(
        self,
        z_threshold: float = 2.5,
        target_columns: List[str] = None,
    ):
        self.z_threshold = z_threshold
        self.target_columns = target_columns or ["error_count", "critical_count", "total_logs"]
        self.means_: Dict[str, float] = {}
        self.stds_: Dict[str, float] = {}
        self.is_fitted_: bool = False

    def fit(self, feature_df: pd.DataFrame) -> "ZScoreDetector":
        """Learn baseline mean and standard deviation from healthy historical windows."""
        self.means_ = {}
        self.stds_ = {}
        if feature_df.empty or len(feature_df) < 2:
            self.is_fitted_ = False
            return self

        for col in self.target_columns:
            if col in feature_df.columns:
                vals = feature_df[col].values.astype(float)
                self.means_[col] = float(np.mean(vals))
                self.stds_[col] = float(np.std(vals))
        self.is_fitted_ = bool(self.means_)
        return self

    def predict(self, feature_df: pd.DataFrame) -> pd.DataFrame:
        """Score windows using previously fitted means and stds."""
        if feature_df.empty:
            return feature_df

        df = feature_df.copy()
        n_samples = len(df)

        if not self.is_fitted_:
            df["zscore_anomaly"] = False
            df["max_zscore"] = 0.0
            df["zscore_reason"] = "Insufficient baseline samples for Z-Score (< 2 windows)"
            return df

        z_matrices: Dict[str, np.ndarray] = {}
        for col, mean in self.means_.items():
            if col not in df.columns:
                continue
            values = df[col].values.astype(float)
            std = self.stds_.get(col, 0.0)
            if std > 1e-6:
                z_matrices[col] = (values - mean) / std
            else:
                # Zero-variance baseline: flag clear positive deviations above baseline mean
                z_matrices[col] = np.where(values > mean + 1e-6, (values - mean), 0.0)

        anomalies: List[bool] = []
        max_scores: List[float] = []
        reasons: List[str] = []

        for i in range(n_samples):
            max_z = 0.0
            trigger_reasons = []
            for col, z_vals in z_matrices.items():
                z = float(z_vals[i])
                if abs(z) > abs(max_z):
                    max_z = z
                if z >= self.z_threshold:
                    val = df[col].iloc[i]
                    trigger_reasons.append(f"{col} spike (Z={z:.2f}, val={val})")

            anomalies.append(len(trigger_reasons) > 0)
            max_scores.append(round(max_z, 2))
            reasons.append("; ".join(trigger_reasons) if trigger_reasons else "")

        df["zscore_anomaly"] = anomalies
        df["max_zscore"] = max_scores
        df["zscore_reason"] = reasons
        return df

    def detect(self, feature_df: pd.DataFrame) -> pd.DataFrame:
        """
        If not pre-fitted on a baseline, fits retrospectively on feature_df (requires >= 3 windows).
        """
        if not self.is_fitted_:
            if len(feature_df) < 3:
                df = feature_df.copy()
                if not df.empty:
                    df["zscore_anomaly"] = False
                    df["max_zscore"] = 0.0
                    df["zscore_reason"] = "Insufficient data points for statistical analysis (< 3 windows)"
                return df
            self.fit(feature_df)
        return self.predict(feature_df)
