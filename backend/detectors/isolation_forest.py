"""
Isolation Forest Machine Learning Anomaly Detector.
Supports both retrospective outlier detection and separate baseline fit/predict.
"""

from typing import List, Optional
import pandas as pd
from sklearn.ensemble import IsolationForest
from backend.pipeline.feature_extraction import get_feature_matrix


class IsolationForestDetector:
    """
    Isolation Forest identifies anomalies by isolating outliers in feature space.
    Can be trained on a healthy baseline via fit(baseline_df) and evaluated via predict(target_df).
    """

    def __init__(
        self,
        contamination: float = 0.10,
        n_estimators: int = 100,
        random_state: int = 42,
        feature_columns: Optional[List[str]] = None,
    ):
        self.contamination = contamination
        self.n_estimators = n_estimators
        self.random_state = random_state
        self.feature_columns = feature_columns
        self.model: Optional[IsolationForest] = None
        self.is_fitted_: bool = False

    def fit(self, feature_df: pd.DataFrame) -> "IsolationForestDetector":
        """Train Isolation Forest on historical/baseline feature windows."""
        if feature_df.empty or len(feature_df) < 2:
            self.model = None
            self.is_fitted_ = False
            return self

        X = get_feature_matrix(feature_df, columns=self.feature_columns)
        n_samples = len(X)
        eff_contamination = min(self.contamination, max(1.0 / n_samples, 0.01))

        self.model = IsolationForest(
            n_estimators=self.n_estimators,
            contamination=eff_contamination,
            random_state=self.random_state,
        )
        self.model.fit(X)
        self.is_fitted_ = True
        return self

    def predict(self, feature_df: pd.DataFrame) -> pd.DataFrame:
        """Predict anomalies on unseen feature windows using the fitted model."""
        if feature_df.empty:
            return feature_df

        df = feature_df.copy()
        if not self.is_fitted_ or self.model is None:
            df["iforest_anomaly"] = False
            df["iforest_score"] = 0.0
            df["iforest_reason"] = "Insufficient samples to train Isolation Forest (< 2 windows)"
            return df

        X = get_feature_matrix(df, columns=self.feature_columns)
        preds = self.model.predict(X)
        scores = self.model.decision_function(X)

        df["iforest_anomaly"] = preds == -1
        df["iforest_score"] = scores.round(4)

        reasons: List[str] = []
        for i, is_anom in enumerate(df["iforest_anomaly"]):
            if is_anom:
                reasons.append(f"Multivariate feature anomaly (score={scores[i]:.3f})")
            else:
                reasons.append("")

        df["iforest_reason"] = reasons
        return df

    def detect(self, feature_df: pd.DataFrame) -> pd.DataFrame:
        """
        Retrospective detection if not already fitted on a baseline;
        otherwise predicts using the pre-trained baseline model.
        """
        if not self.is_fitted_:
            self.fit(feature_df)
        return self.predict(feature_df)
