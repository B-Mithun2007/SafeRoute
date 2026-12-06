"""Validated CART DecisionTreeClassifier loader for SafeRoute-AI.

Loads a trained scikit-learn DecisionTreeClassifier artifact from ``ML_MODEL_PATH``
(resolved relative to the repository root when relative) using joblib, and validates
the artifact type, feature schema, explicit string class labels, and required
provenance metadata before allowing inference.

SECURITY WARNING:
  ``joblib.load()`` uses Python pickle deserialization under the hood and can
  execute arbitrary code. ONLY trusted, internally generated model artifacts
  from ``ML_MODEL_PATH`` may be loaded. Never load user-uploaded or untrusted
  files.

ML INTEGRATION CONTRACTS:
  1. Current route-level contract (``route_level_v1``):
     - Expects a scikit-learn DecisionTreeClassifier trained on the 8 route-level
       features in ``MODEL_FEATURE_NAMES`` with explicit string risk labels.
     - Validated against ``training_region_bbox`` before inference; routes outside
       the bounding box fall back to rule-based scoring or UNKNOWN.
  2. Planned grid-cell x time-band contract (``grid_cell_time_band_v1``):
     - Will call ``predict_cell_risk(cells, time_band)`` from ``ml/src/predict.py``
       and aggregate cell risk along the route.
     - Artifacts declaring a non-route-level ``model_format`` are rejected here
       and never silently treated as route-level 8-feature models.
"""

import math
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Optional, Sequence, Tuple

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

VALID_RISK_CLASS_LABELS = frozenset(
    {"LOW_RISK", "MODERATE_RISK", "ELEVATED_RISK", "HIGH_RISK"}
)

REQUIRED_ARTIFACT_METADATA_KEYS: Tuple[str, ...] = (
    "model",
    "feature_names",
    "class_labels",
    "model_version",
    "training_region_bbox",
    "data_period",
    "data_source",
    "is_synthetic",
)

# Resolve relative to repository root (SafeRoute/), where ml/ lives.
REPO_ROOT = Path(__file__).resolve().parent.parent.parent.parent
DEFAULT_MODEL_RELATIVE_PATH = "ml/models/safety_model.joblib"


@dataclass(frozen=True)
class ModelMetadata:
    """Validated provenance and contract metadata for a loaded ML artifact."""

    model_version: str
    class_labels: Tuple[str, ...]
    training_region_bbox: Tuple[float, float, float, float]  # (min_lat, min_lng, max_lat, max_lng)
    data_period: str
    data_source: str
    is_synthetic: bool


@dataclass(frozen=True)
class ModelLoadResult:
    """Result of attempting to load and validate a CART model artifact."""

    model: Optional[DecisionTreeClassifier]
    model_path: Path
    status: str  # "loaded" | "missing" | "invalid_artifact" | "incompatible_schema" | "rejected_synthetic"
    error: Optional[str] = None
    metadata: Optional[ModelMetadata] = None


def resolve_model_path(model_path: Optional[str] = None) -> Path:
    """Resolves ML_MODEL_PATH relative to the repository root when relative."""
    raw = (
        model_path
        if model_path is not None
        else os.getenv("ML_MODEL_PATH", DEFAULT_MODEL_RELATIVE_PATH)
    )
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = REPO_ROOT / candidate
    return candidate


def _validate_bbox(raw_bbox: Any) -> Optional[Tuple[float, float, float, float]]:
    """Validates training_region_bbox as (min_lat, min_lng, max_lat, max_lng)."""
    if isinstance(raw_bbox, dict):
        keys = ("min_lat", "min_lng", "max_lat", "max_lng")
        if not all(k in raw_bbox for k in keys):
            return None
        coords = [raw_bbox[k] for k in keys]
    elif isinstance(raw_bbox, (list, tuple)) and len(raw_bbox) == 4:
        coords = list(raw_bbox)
    else:
        return None

    try:
        min_lat, min_lng, max_lat, max_lng = (float(c) for c in coords)
    except (TypeError, ValueError):
        return None

    if not all(math.isfinite(c) for c in (min_lat, min_lng, max_lat, max_lng)):
        return None

    if not (-90.0 <= min_lat < max_lat <= 90.0 and -180.0 <= min_lng < max_lng <= 180.0):
        return None
    return (min_lat, min_lng, max_lat, max_lng)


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


def _validate_artifact_metadata(
    artifact: Dict[str, Any],
    model: DecisionTreeClassifier,
) -> Tuple[Optional[ModelMetadata], Optional[str], str]:
    """Validates required provenance metadata and explicit string class labels."""
    declared_format = artifact.get("model_format")
    if declared_format is not None and declared_format != "route_level_v1":
        return (
            None,
            f"Unsupported model_format {declared_format!r} for route-level loader; expected 'route_level_v1'.",
            "incompatible_schema",
        )

    missing_keys = [k for k in REQUIRED_ARTIFACT_METADATA_KEYS if k not in artifact]
    if missing_keys:
        return (
            None,
            f"Model artifact missing required metadata keys: {', '.join(missing_keys)}.",
            "invalid_artifact",
        )

    raw_labels = artifact.get("class_labels")
    if (
        not isinstance(raw_labels, (list, tuple))
        or len(raw_labels) == 0
        or not all(isinstance(lbl, str) and lbl in VALID_RISK_CLASS_LABELS for lbl in raw_labels)
    ):
        return (
            None,
            "Model artifact 'class_labels' must be a non-empty sequence of explicit risk-level strings.",
            "invalid_artifact",
        )

    if len(raw_labels) != len(set(raw_labels)):
        return (
            None,
            "Model artifact 'class_labels' contains duplicate labels.",
            "invalid_artifact",
        )

    model_classes = tuple(str(c) for c in model.classes_)
    if tuple(raw_labels) != model_classes:
        return (
            None,
            f"Artifact 'class_labels' {tuple(raw_labels)} does not exactly match model.classes_ {model_classes}.",
            "invalid_artifact",
        )

    model_version = artifact.get("model_version")
    data_period = artifact.get("data_period")
    data_source = artifact.get("data_source")
    if not all(isinstance(v, str) and v.strip() for v in (model_version, data_period, data_source)):
        return (
            None,
            "Model metadata fields 'model_version', 'data_period', and 'data_source' must be non-empty strings.",
            "invalid_artifact",
        )

    bbox = _validate_bbox(artifact.get("training_region_bbox"))
    if bbox is None:
        return (
            None,
            "Model metadata 'training_region_bbox' must be a valid (min_lat, min_lng, max_lat, max_lng) bounding box.",
            "invalid_artifact",
        )

    is_synthetic = artifact.get("is_synthetic")
    if not isinstance(is_synthetic, bool):
        return (
            None,
            "Model metadata 'is_synthetic' must be a boolean.",
            "invalid_artifact",
        )

    environment = os.getenv("ENVIRONMENT", "development").strip().lower()
    if is_synthetic and environment != "test":
        return (
            None,
            f"Synthetic ML model artifacts (is_synthetic=True) are rejected in ENVIRONMENT={environment!r}.",
            "rejected_synthetic",
        )

    return (
        ModelMetadata(
            model_version=model_version.strip(),
            class_labels=tuple(raw_labels),
            training_region_bbox=bbox,
            data_period=data_period.strip(),
            data_source=data_source.strip(),
            is_synthetic=is_synthetic,
        ),
        None,
        "loaded",
    )


def load_cart_model(model_path: Optional[str] = None) -> ModelLoadResult:
    """Loads and validates a trusted DecisionTreeClassifier artifact from ML_MODEL_PATH."""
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

    if not isinstance(artifact, dict):
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Model artifact must be a metadata dictionary containing 'model' and provenance fields.",
        )

    candidate_model: Any = artifact.get("model")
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

    # Do not assume integer classes automatically map to risk levels
    if not all(isinstance(c, str) and c in VALID_RISK_CLASS_LABELS for c in candidate_model.classes_):
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="DecisionTreeClassifier.classes_ must contain explicit risk-level strings.",
        )

    declared_features: Optional[Sequence[str]] = artifact.get("feature_names")
    schema_error = _validate_feature_schema(candidate_model, declared_features)
    if schema_error:
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status="incompatible_schema",
            error=schema_error,
        )

    metadata, meta_error, meta_status = _validate_artifact_metadata(artifact, candidate_model)
    if meta_error or metadata is None:
        return ModelLoadResult(
            model=None,
            model_path=resolved,
            status=meta_status,
            error=meta_error,
        )

    return ModelLoadResult(
        model=candidate_model,
        model_path=resolved,
        status="loaded",
        error=None,
        metadata=metadata,
    )


@lru_cache(maxsize=4)
def get_cached_cart_model(resolved_path_str: str, environment: str) -> ModelLoadResult:
    """Caches validated model loading per (resolved_path, environment) so requests do not reload."""
    # environment is part of the cache key so ENVIRONMENT=test vs production never collides.
    _ = environment
    return load_cart_model(resolved_path_str)
