"""
Pydantic schemas for structured LLM inputs and outputs.
"""

from typing import List, Optional, Literal
from pydantic import BaseModel, Field


class AnomalyContext(BaseModel):
    """Data payload compiled by the pipeline and fed into the LLM."""
    incident_id: str
    time_window: str
    duration_label: str = "1min"
    window_count: int = 1
    severity_hint: str
    total_logs: int
    error_count: int
    critical_count: int
    warning_count: int
    baseline_error_rate: float = 0.0
    observed_error_rate: float = 0.0
    affected_services: List[str] = Field(default_factory=list)
    detector_summary: str
    top_templates: List[str]
    sample_raw_logs: List[str]
    surrounding_context_logs: List[str] = Field(default_factory=list)
    evidence_ids: List[str] = Field(default_factory=list)
    redaction_count: int = 0


class LLMAnalysisResult(BaseModel):
    """Structured, validated response returned by the LLM."""
    title: str = Field(description="Short, descriptive title of the incident")
    severity: Literal["critical", "high", "medium", "low"] = Field(
        description="Assessed severity level"
    )
    probable_root_cause: str = Field(
        description="The most probable technical cause based on log evidence"
    )
    confidence: Literal["high", "medium", "low"] = Field(
        description="Confidence in the diagnosed root cause"
    )
    explanation: str = Field(
        description="Clear, human-readable summary of what happened"
    )
    recommended_actions: List[str] = Field(
        description="Concrete, actionable troubleshooting steps"
    )
    observed_symptoms: List[str] = Field(
        default_factory=list,
        description="Concrete symptoms observed directly in the supplied logs",
    )
    alternative_causes: List[str] = Field(
        default_factory=list,
        description="Alternative plausible causes given the evidence",
    )
    supporting_evidence_ids: List[str] = Field(
        default_factory=list,
        description="Log IDs (e.g. L00042) supporting the diagnosis",
    )
    affected_services: List[str] = Field(
        default_factory=list,
        description="Services/components impacted during the incident",
    )
    missing_information: List[str] = Field(
        default_factory=list,
        description="Additional telemetry or logs needed if evidence is incomplete",
    )
    diagnosis_source: str = Field(
        default="fallback",
        description="Provider that generated the diagnosis (gemini, openai, or fallback)",
    )
    fallback_reason: Optional[str] = Field(
        default=None,
        description="Reason why heuristic fallback was used, if applicable",
    )
