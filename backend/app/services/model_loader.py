"""Validated CART DecisionTreeClassifier loader for SafeRoute-AI.

Loads a trained scikit-learn DecisionTreeClassifier from ``ML_MODEL_PATH``
using joblib and validates the artifact type and feature schema before
allowing inference. Never fabricates models or trains on synthetic data.
"""

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional, Sequence, Tuple

import joblib
from sklearn.tree import DecisionTreeClassifier

# Canonical feature order expected by both training and inference.
# Missing numeric values must be represented as np.nan (never replaced with 0).
MODEL_FEATURE_NAMES: Tuple[str, ...] = (
    "incident_count",
    "verified_incident_count",
    "unverified_incident_count",
    "average_incident_severity",
    "intersecting_safety_zone_count",
    "average_safety_zone_score",
    "safety_zone_coverage_ratio",
    "well_lit_segments_ratio",
)

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_MODEL_RELATIVE_PATH = "ml/models/safety_model.joblib"


@dataclass(frozen=True)
class ModelLoadResult:
    """Result of attempting to load and validate a CART model artifact."""

    model: Optional[DecisionTreeClassifier]
    model_path: Path
    status: str  # "loaded" | "missing" | "invalid_artifact" | "incompatible_schema"
    error: Optional[str] = None


def resolve_model_path(model_path: Optional[str] = None) -> Path:
    """Resolves ML_MODEL_PATH relative to backend/ when a relative path is given."""
    raw = model_path if model_path is not None else os.getenv("ML_MODEL_PATH", DEFAULT_MODEL_RELATIVE_PATH)
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = BACKEND_DIR / candidate
    return candidate


def _validate_feature_schema(
    model: DecisionTreeClassifier,
    declared_features: Optional[Sequence[str]] = None,
) -> Optional[str]:
    """Validates that the model expects MODEL_FEATURE_NAMES in exact order."""
    expected_count = len(MODEL_FEATURE_NAMES)

    n_features = getattr(model, "n_features_in_", None)
    if n_features is not None and int(n_features) != expected_count:
        return (
            f"Incompatible model feature count: expected {expected_count}, "
            f"got {n_features}."
        )

    if declared_features is not None:
        if tuple(declared_features) != MODEL_FEATURE_NAMES:
            return (
                f"Incompatible declared feature schema: expected {MODEL_FEATURE_NAMES}, "
                f"got {tuple(declared_features)}."
            )

    model_feature_names = getattr(model, "feature_names_in_", None)
    if model_feature_names is not None:
        if tuple(str(name) for name in model_feature_names) != MODEL_FEATURE_NAMES:
            return (
                f"Incompatible sklearn feature_names_in_: expected {MODEL_FEATURE_NAMES}, "
                f"got {tuple(model_feature_names)}."
            )

    return None


def load_cart_model(model_path: Optional[str] = None) -> ModelLoadResult:
    """Loads and validates a DecisionTreeClassifier artifact from ML_MODEL_PATH."""
    resolved = resolve_model_path(model_path)

    if not resolved.exists() or not resolved.is_file():
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="missing",
            error=f"Model file not found at {resolved}.",
        )

    try:
        artifact: Any = joblib.load(resolved)
    except Exception as exc:
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error=f"Failed to deserialize model artifact: {exc}",
        )

    declared_features: Optional[Sequence[str]] = None
    candidate_model: Any = artifact

    if isinstance(artifact, dict):
        candidate_model = artifact.get("model")
        declared_features = artifact.get("feature_names")

    if not isinstance(candidate_model, DecisionTreeClassifier):
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Artifact does not contain a valid scikit-learn DecisionTreeClassifier.",
        )

    # Ensure the DecisionTreeClassifier has actually been fitted
    if not hasattr(candidate_model, "tree_") or not hasattr(candidate_model, "classes_"):
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="DecisionTreeClassifier artifact is not fitted.",
        )

    schema_error = _validate_feature_schema(candidate_model, declared_features)
    if schema_error:
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="incompatible_schema",
            error=schema_error,
        )

    return ModelLoadResult(
        model=candidate_model,
        model_path=resolved,
        status="loaded",
        error=None,
    )
