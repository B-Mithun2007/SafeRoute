"""Modular Safety Scoring and CART ML Inference Service for SafeRoute-AI.

Combines:
  1. Consistent feature engineering from Phase 2B SpatialAssessment.
  2. Transparent, configurable rule-based baseline when sufficient data exists.
  3. Optional scikit-learn DecisionTreeClassifier (CART) inference when a
     validated model artifact is available at ML_MODEL_PATH.
  4. Honest UNKNOWN classification with null scores when meaningful spatial
     evidence is unavailable.

Safety & reliability guarantees:
  - Missing data is never treated as zero risk or proof of safety.
  - Lighting remains null/unavailable until a real data source exists.
  - Verified and unverified incident reports are scored separately.
  - No route is ever claimed to be guaranteed safe.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Dict, List, Literal, Optional, Tuple

import numpy as np
from sklearn.tree import DecisionTreeClassifier

from app.schemas.route import (
    CoverageStatus,
    DataCoverage,
    RiskLevel,
    RoutePreferences,
    SafetyFactors,
)
from app.services.model_loader import MODEL_FEATURE_NAMES, load_cart_model
from app.services.spatial_service import SpatialAssessment

ScoringMode = Literal["RULE_BASED", "ML"]

SAFETY_DISCLAIMER = (
    "Estimated risk scores are based on available community reports and mapped "
    "zones. They do not guarantee real-world safety."
)

# Risk-score thresholds in [0, 100] (higher risk_score = higher estimated risk)
RISK_THRESHOLDS: Tuple[Tuple[float, RiskLevel], ...] = (
    (25.0, "LOW_RISK"),
    (50.0, "MODERATE_RISK"),
    (75.0, "ELEVATED_RISK"),
)

_RISK_CLASS_LABELS = {"LOW_RISK", "MODERATE_RISK", "ELEVATED_RISK", "HIGH_RISK"}
_INT_TO_RISK_LEVEL: Dict[int, RiskLevel] = {
    0: "LOW_RISK",
    1: "MODERATE_RISK",
    2: "ELEVATED_RISK",
    3: "HIGH_RISK",
}
_RISK_LEVEL_MIDPOINT: Dict[RiskLevel, float] = {
    "LOW_RISK": 15.0,
    "MODERATE_RISK": 37.5,
    "ELEVATED_RISK": 62.5,
    "HIGH_RISK": 87.5,
}


@dataclass(frozen=True)
class BaselineConfig:
    """Configurable weights for the transparent rule-based baseline scorer."""

    base_unknown_overhead_risk: float = 20.0
    verified_incident_weight: float = 14.0
    max_verified_incident_penalty: float = 55.0
    unverified_incident_weight: float = 6.0
    max_unverified_incident_penalty: float = 25.0
    max_zone_risk_adjustment: float = 12.0
    min_baseline_risk_floor: float = 5.0


@dataclass(frozen=True)
class FeatureVector:
    """Structured feature representation matching MODEL_FEATURE_NAMES."""

    incident_count: int
    verified_incident_count: int
    unverified_incident_count: int
    average_incident_severity: Optional[float]
    intersecting_safety_zone_count: int
    average_safety_zone_score: Optional[float]
    safety_zone_coverage_ratio: float
    well_lit_segments_ratio: Optional[float]

    def to_model_array(self) -> np.ndarray:
        """Converts features into a (1, 8) float64 array in MODEL_FEATURE_NAMES order.

        Missing values remain np.nan so they are never replaced with reassuring zeros.
        """
        values = [
            float(self.incident_count),
            float(self.verified_incident_count),
            float(self.unverified_incident_count),
            float(self.average_incident_severity)
            if self.average_incident_severity is not None
            else np.nan,
            float(self.intersecting_safety_zone_count),
            float(self.average_safety_zone_score)
            if self.average_safety_zone_score is not None
            else np.nan,
            float(self.safety_zone_coverage_ratio),
            float(self.well_lit_segments_ratio)
            if self.well_lit_segments_ratio is not None
            else np.nan,
        ]
        return np.array([values], dtype=np.float64)


@dataclass(frozen=True)
class SafetyEvaluationResult:
    """Complete safety-scoring output for a candidate route."""

    safety_score: Optional[float]
    risk_score: Optional[float]
    risk_level: RiskLevel
    scoring_mode: ScoringMode
    data_coverage_ratio: float
    data_coverage_note: str
    safety_factors: SafetyFactors
    data_coverage: DataCoverage
    explanations: List[str]
    disclaimer: str = SAFETY_DISCLAIMER


def extract_features(assessment: SpatialAssessment) -> FeatureVector:
    """Builds a FeatureVector from a SpatialAssessment without fabricating missing fields."""
    return FeatureVector(
        incident_count=assessment.incident_count,
        verified_incident_count=assessment.verified_incident_count,
        unverified_incident_count=assessment.unverified_incident_count,
        average_incident_severity=assessment.average_incident_severity,
        intersecting_safety_zone_count=assessment.intersecting_safety_zone_count,
        average_safety_zone_score=assessment.average_safety_zone_score,
        safety_zone_coverage_ratio=assessment.safety_zone_coverage_ratio,
        well_lit_segments_ratio=None if not assessment.has_lighting_data else assessment.well_lit_segments_ratio,
    )


def map_risk_score_to_level(risk_score: float) -> RiskLevel:
    """Maps a numeric risk score in [0, 100] to a categorical RiskLevel."""
    for upper_bound, label in RISK_THRESHOLDS:
        if risk_score < upper_bound:
            return label
    return "HIGH_RISK"


def _compute_data_coverage(assessment: SpatialAssessment) -> Tuple[DataCoverage, float, bool]:
    """Determines domain coverage ratio (0.0–1.0) and whether evidence is sufficient."""
    usable_zone_data = (
        assessment.has_safety_zone_data
        and assessment.intersecting_safety_zone_count > 0
        and assessment.average_safety_zone_score is not None
    )
    available_domains = sum(
        [
            1 if assessment.has_incident_data else 0,
            1 if usable_zone_data else 0,
            1 if assessment.has_lighting_data else 0,
        ]
    )
    coverage_ratio = round(available_domains / 3.0, 2)

    if available_domains == 0:
        status: CoverageStatus = "NO_DATA"
    elif available_domains == 3:
        status = "FULL"
    else:
        status = "PARTIAL"

    has_sufficient_evidence = assessment.has_incident_data or usable_zone_data
    coverage_note = (
        f"Domain coverage {coverage_ratio:.0%} "
        f"(proportion of incident, safety-zone, and lighting domains available; "
        f"not a measure of statistical accuracy)."
    )
    coverage = DataCoverage(
        has_incident_data=assessment.has_incident_data,
        has_safety_zone_data=assessment.has_safety_zone_data,
        has_lighting_data=assessment.has_lighting_data,
        coverage_status=status,
        coverage_ratio=coverage_ratio,
        coverage_note=coverage_note,
        latest_incident_at=assessment.latest_incident_at,
    )
    return coverage, coverage_ratio, has_sufficient_evidence


def _build_explanations(
    assessment: SpatialAssessment,
    has_sufficient_evidence: bool,
) -> List[str]:
    """Generates transparent explanations grounded strictly in observed spatial data."""
    explanations: List[str] = []

    if not has_sufficient_evidence:
        explanations.append(
            "Insufficient safety data exists to assess this route reliably."
        )
    else:
        if assessment.has_incident_data:
            if assessment.incident_count == 0:
                explanations.append(
                    "No active incident reports were found within 100m in the available incident dataset."
                )
            else:
                if assessment.verified_incident_count > 0:
                    sev_note = (
                        f" (avg reported severity {assessment.average_incident_severity:.1f}/5)"
                        if assessment.average_incident_severity is not None
                        else ""
                    )
                    explanations.append(
                        f"{assessment.verified_incident_count} verified incident report(s) "
                        f"found within 100m of this route{sev_note}."
                    )
                if assessment.unverified_incident_count > 0:
                    explanations.append(
                        f"{assessment.unverified_incident_count} unverified community report(s) "
                        "within 100m are included separately with lower weighting."
                    )
        else:
            explanations.append(
                "Incident dataset coverage is unavailable for this area."
            )

        if assessment.intersecting_safety_zone_count > 0:
            pct = round(assessment.safety_zone_coverage_ratio * 100)
            if assessment.average_safety_zone_score is not None:
                explanations.append(
                    f"Safety-zone information covers ~{pct}% of this route across "
                    f"{assessment.intersecting_safety_zone_count} zone(s) "
                    f"(avg community score {assessment.average_safety_zone_score:.2f}/1.00; not a guarantee)."
                )
            else:
                explanations.append(
                    f"Route intersects {assessment.intersecting_safety_zone_count} safety zone(s), "
                    "but no numeric zone safety scores are recorded."
                )
        elif assessment.has_safety_zone_data:
            explanations.append("This route does not intersect any mapped safety zones.")
        else:
            explanations.append("Safety-zone data is unavailable for this area.")

    if not assessment.has_lighting_data:
        explanations.append(
            "Street-lighting information is unavailable; unknown factors are not treated as zero risk."
        )

    return explanations


def _build_safety_factors(features: FeatureVector) -> SafetyFactors:
    return SafetyFactors(
        incident_count=features.incident_count,
        incident_count_within_100m=features.incident_count,
        verified_incident_count=features.verified_incident_count,
        unverified_incident_count=features.unverified_incident_count,
        average_incident_severity=features.average_incident_severity,
        recent_incidents_30d=features.incident_count,
        intersecting_safety_zone_count=features.intersecting_safety_zone_count,
        safety_zone_coverage_ratio=features.safety_zone_coverage_ratio,
        average_safety_zone_score=features.average_safety_zone_score,
        average_zone_safety_score=features.average_safety_zone_score,
        well_lit_segments_ratio=features.well_lit_segments_ratio,
    )


class SafetyScorer:
    """Modular route safety scorer supporting rule-based baseline and CART ML."""

    def __init__(
        self,
        baseline_config: Optional[BaselineConfig] = None,
        model_path: Optional[str] = None,
        enable_ml: bool = True,
    ) -> None:
        self.config = baseline_config or BaselineConfig()
        self.model_path = model_path
        self.enable_ml = enable_ml
        self._model_result = load_cart_model(model_path) if enable_ml else None

    @property
    def loaded_model(self) -> Optional[DecisionTreeClassifier]:
        if self._model_result is None:
            return None
        return self._model_result.model

    def score_route(
        self,
        assessment: SpatialAssessment,
        preferences: Optional[RoutePreferences] = None,
    ) -> SafetyEvaluationResult:
        """Evaluates route safety using ML (if validated) or the rule-based baseline.

        Returns UNKNOWN with null scores when insufficient spatial evidence exists.
        """
        features = extract_features(assessment)
        safety_factors = _build_safety_factors(features)
        coverage, coverage_ratio, has_sufficient_evidence = _compute_data_coverage(assessment)
        explanations = _build_explanations(assessment, has_sufficient_evidence)
        coverage_note = (
            f"Domain coverage {coverage_ratio:.0%} "
            f"(proportion of incident, safety-zone, and lighting domains available; "
            f"not a measure of statistical accuracy)."
        )

        if not has_sufficient_evidence:
            return SafetyEvaluationResult(
                safety_score=None,
                risk_score=None,
                risk_level="UNKNOWN",
                scoring_mode="RULE_BASED",
                data_coverage_ratio=coverage_ratio,
                data_coverage_note=coverage_note,
                safety_factors=safety_factors,
                data_coverage=coverage,
                explanations=explanations,
            )

        if self.loaded_model is not None:
            ml_result = self._try_ml_inference(
                model=self.loaded_model,
                features=features,
                safety_factors=safety_factors,
                coverage=coverage,
                coverage_ratio=coverage_ratio,
                coverage_note=coverage_note,
                explanations=explanations,
            )
            if ml_result is not None:
                return ml_result

        return self._score_rule_based(
            assessment=assessment,
            preferences=preferences,
            safety_factors=safety_factors,
            coverage=coverage,
            coverage_ratio=coverage_ratio,
            coverage_note=coverage_note,
            explanations=explanations,
        )

    def _try_ml_inference(
        self,
        model: DecisionTreeClassifier,
        features: FeatureVector,
        safety_factors: SafetyFactors,
        coverage: DataCoverage,
        coverage_ratio: float,
        coverage_note: str,
        explanations: List[str],
    ) -> Optional[SafetyEvaluationResult]:
        """Runs validated CART DecisionTreeClassifier inference; returns None on failure."""
        try:
            x_input = features.to_model_array()
            if x_input.shape != (1, len(MODEL_FEATURE_NAMES)):
                return None

            raw_pred = model.predict(x_input)[0]
            risk_level = self._normalize_ml_label(raw_pred)
            if risk_level is None:
                return None

            risk_score = _RISK_LEVEL_MIDPOINT[risk_level]
            if hasattr(model, "predict_proba"):
                probs = model.predict_proba(x_input)[0]
                weighted_risk = 0.0
                valid_classes = True
                for cls_val, prob in zip(model.classes_, probs):
                    cls_label = self._normalize_ml_label(cls_val)
                    if cls_label is None:
                        valid_classes = False
                        break
                    weighted_risk += float(prob) * _RISK_LEVEL_MIDPOINT[cls_label]
                if valid_classes:
                    risk_score = round(min(100.0, max(0.0, weighted_risk)), 2)

            safety_score = round(100.0 - risk_score, 2)
            return SafetyEvaluationResult(
                safety_score=safety_score,
                risk_score=risk_score,
                risk_level=risk_level,
                scoring_mode="ML",
                data_coverage_ratio=coverage_ratio,
                data_coverage_note=coverage_note,
                safety_factors=safety_factors,
                data_coverage=coverage,
                explanations=explanations,
            )
        except Exception:
            # Never fabricate ML predictions; fall back cleanly to RULE_BASED.
            return None

    @staticmethod
    def _normalize_ml_label(raw_label: object) -> Optional[RiskLevel]:
        if isinstance(raw_label, str) and raw_label in _RISK_CLASS_LABELS:
            return raw_label  # type: ignore[return-value]
        if isinstance(raw_label, (int, np.integer)):
            return _INT_TO_RISK_LEVEL.get(int(raw_label))
        return None

    def _score_rule_based(
        self,
        assessment: SpatialAssessment,
        preferences: Optional[RoutePreferences],
        safety_factors: SafetyFactors,
        coverage: DataCoverage,
        coverage_ratio: float,
        coverage_note: str,
        explanations: List[str],
    ) -> SafetyEvaluationResult:
        cfg = self.config
        risk_score = cfg.base_unknown_overhead_risk

        severity_multiplier = (
            assessment.average_incident_severity / 3.0
            if assessment.average_incident_severity is not None
            else 1.0
        )

        # Amplify incident penalty slightly when user opts to avoid high-incident zones
        incident_pref_factor = 1.15 if (preferences and preferences.avoid_high_incident_zones) else 1.0

        verified_penalty = min(
            cfg.max_verified_incident_penalty,
            assessment.verified_incident_count
            * cfg.verified_incident_weight
            * severity_multiplier
            * incident_pref_factor,
        )
        unverified_penalty = min(
            cfg.max_unverified_incident_penalty,
            assessment.unverified_incident_count
            * cfg.unverified_incident_weight
            * severity_multiplier
            * incident_pref_factor,
        )
        risk_score += verified_penalty + unverified_penalty

        # Apply safety-zone adjustment only when usable non-null zone data exists
        if (
            assessment.has_safety_zone_data
            and assessment.intersecting_safety_zone_count > 0
            and assessment.average_safety_zone_score is not None
        ):
            # Zone score in [0, 1] centered at 0.5 -> positive score slightly lowers risk,
            # low zone score increases risk; never treated as a safety guarantee.
            centered_zone = (assessment.average_safety_zone_score - 0.5) * 2.0
            zone_adjustment = (
                cfg.max_zone_risk_adjustment
                * assessment.safety_zone_coverage_ratio
                * centered_zone
            )
            risk_score -= zone_adjustment

        risk_score = round(min(100.0, max(cfg.min_baseline_risk_floor, risk_score)), 2)
        safety_score = round(100.0 - risk_score, 2)
        risk_level = map_risk_score_to_level(risk_score)

        return SafetyEvaluationResult(
            safety_score=safety_score,
            risk_score=risk_score,
            risk_level=risk_level,
            scoring_mode="RULE_BASED",
            data_coverage_ratio=coverage_ratio,
            data_coverage_note=coverage_note,
            safety_factors=safety_factors,
            data_coverage=coverage,
            explanations=explanations,
        )
