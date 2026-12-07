"""Cell-level ML model loader for SafeRoute-AI (`grid_cell_time_band_v1`).

Implements the agreed ML <-> Backend contract in ``docs/ml/ML_CONTRACT.md``
(v1.0). Kept strictly separate from the legacy route-level loader
(``model_loader.py`` / ``ML_MODEL_PATH``).

Environment variable:
  - ``ML_CELL_MODEL_PATH`` (default: ``ml/models/cell_risk_model.joblib`` relative
    to repository root).

SECURITY WARNING:
  ``joblib.load()`` uses pickle deserialization and can execute arbitrary code.
  ONLY trusted artifacts produced by ``ml/src/train.py`` may be loaded.

SAFETY RULE:
  Current cell-level models are trained on synthetic data; ML inference is
  restricted to ``ENVIRONMENT=test`` only.
"""

import math
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, FrozenSet, Optional, Sequence, Tuple

import joblib
from sklearn.tree import DecisionTreeClassifier

from app.services.model_loader import (
    REPO_ROOT,
    VALID_RISK_CLASS_LABELS,
    _validate_bbox,
)

CELL_MODEL_CONTRACT = "grid_cell_time_band_v1"
DEFAULT_CELL_MODEL_RELATIVE_PATH = "ml/models/cell_risk_model.joblib"
DEFAULT_CELL_SIZE_METERS = 500.0

REQUIRED_CELL_ARTIFACT_KEYS: Tuple[str, ...] = (
    "model_format",
    "model",
    "feature_names",
    "class_labels",
    "model_version",
    "training_region_bbox",
    "grid",
    "cell_system",
    "covered_cells",
    "feature_store",
    "features_as_of",
    "data_period",
    "data_source",
    "source_types",
    "is_synthetic",
    "recommended_for_ml_mode",
)


@dataclass(frozen=True)
class CellGridConfig:
    """Validated 500m grid specification from the cell model artifact."""

    min_lat: float
    min_lng: float
    max_lat: float
    max_lng: float
    cell_size_m: float = DEFAULT_CELL_SIZE_METERS


@dataclass(frozen=True)
class CellModelMetadata:
    """Validated provenance and contract metadata for a cell-level ML artifact."""

    model_format: str
    model_version: str
    feature_names: Tuple[str, ...]
    class_labels: Tuple[str, ...]
    training_region_bbox: Tuple[float, float, float, float]
    grid: CellGridConfig
    cell_system: str
    covered_cells: FrozenSet[str]
    features_as_of: str
    data_period: str
    data_source: str
    is_synthetic: bool
    recommended_for_ml_mode: bool


@dataclass(frozen=True)
class CellModelLoadResult:
    """Result of attempting to load and validate a cell-level ML artifact."""

    model: Optional[DecisionTreeClassifier]
    model_path: Path
    status: str  # "loaded" | "missing" | "invalid_artifact" | "incompatible_schema" | "rejected_synthetic"
    error: Optional[str] = None
    metadata: Optional[CellModelMetadata] = None
    feature_store: Optional[Dict[Any, Any]] = None


def resolve_cell_model_path(model_path: Optional[str] = None) -> Path:
    """Resolves ML_CELL_MODEL_PATH relative to repository root when relative."""
    raw = (
        model_path
        if model_path is not None
        else os.getenv("ML_CELL_MODEL_PATH", DEFAULT_CELL_MODEL_RELATIVE_PATH)
    )
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = REPO_ROOT / candidate
    return candidate


def _validate_grid_spec(raw_grid: Any) -> Optional[CellGridConfig]:
    if not isinstance(raw_grid, dict):
        return None
    required = ("min_lat", "min_lng", "max_lat", "max_lng", "cell_size_m")
    if not all(k in raw_grid for k in required):
        return None
    try:
        min_lat = float(raw_grid["min_lat"])
        min_lng = float(raw_grid["min_lng"])
        max_lat = float(raw_grid["max_lat"])
        max_lng = float(raw_grid["max_lng"])
        cell_size_m = float(raw_grid["cell_size_m"])
    except (TypeError, ValueError):
        return None

    if not all(math.isfinite(v) for v in (min_lat, min_lng, max_lat, max_lng, cell_size_m)):
        return None
    if not (-90.0 <= min_lat < max_lat <= 90.0 and -180.0 <= min_lng < max_lng <= 180.0):
        return None
    if cell_size_m <= 0.0:
        return None
    return CellGridConfig(
        min_lat=min_lat,
        min_lng=min_lng,
        max_lat=max_lat,
        max_lng=max_lng,
        cell_size_m=cell_size_m,
    )


def load_cell_model(model_path: Optional[str] = None) -> CellModelLoadResult:
    """Loads and validates a `grid_cell_time_band_v1` artifact from ML_CELL_MODEL_PATH."""
    resolved = resolve_cell_model_path(model_path)

    if not resolved.exists() or not resolved.is_file():
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="missing",
            error=f"Cell model file not found at {resolved}.",
        )

    try:
        artifact: Any = joblib.load(resolved)
    except Exception as exc:
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error=f"Failed to deserialize cell model artifact: {exc}",
        )

    if not isinstance(artifact, dict):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model artifact must be a metadata dictionary.",
        )

    model_format = artifact.get("model_format")
    if model_format != CELL_MODEL_CONTRACT:
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="incompatible_schema",
            error=f"Incompatible model_format {model_format!r}; expected {CELL_MODEL_CONTRACT!r}.",
        )

    missing_keys = [k for k in REQUIRED_CELL_ARTIFACT_KEYS if k not in artifact]
    if missing_keys:
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error=f"Cell model artifact missing required keys: {', '.join(missing_keys)}.",
        )

    candidate_model = artifact.get("model")
    if not isinstance(candidate_model, DecisionTreeClassifier):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Artifact 'model' must be a scikit-learn DecisionTreeClassifier.",
        )

    if not hasattr(candidate_model, "tree_") or not hasattr(candidate_model, "classes_"):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell DecisionTreeClassifier artifact is not fitted.",
        )

    if not all(isinstance(c, str) and c in VALID_RISK_CLASS_LABELS for c in candidate_model.classes_):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model classes_ must contain explicit risk-level strings.",
        )

    raw_features = artifact.get("feature_names")
    if (
        not isinstance(raw_features, (list, tuple))
        or len(raw_features) == 0
        or not all(isinstance(f, str) and f.strip() for f in raw_features)
    ):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="incompatible_schema",
            error="Cell model 'feature_names' must be a non-empty sequence of strings.",
        )

    n_features = getattr(candidate_model, "n_features_in_", None)
    if n_features is not None and int(n_features) != len(raw_features):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="incompatible_schema",
            error=f"Model n_features_in_ ({n_features}) does not match feature_names ({len(raw_features)}).",
        )

    raw_labels = artifact.get("class_labels")
    if (
        not isinstance(raw_labels, (list, tuple))
        or len(raw_labels) == 0
        or not all(isinstance(lbl, str) and lbl in VALID_RISK_CLASS_LABELS for lbl in raw_labels)
        or len(raw_labels) != len(set(raw_labels))
    ):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model 'class_labels' must be unique explicit risk-level strings.",
        )

    if tuple(raw_labels) != tuple(str(c) for c in candidate_model.classes_):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model 'class_labels' does not match model.classes_.",
        )

    bbox = _validate_bbox(artifact.get("training_region_bbox"))
    grid = _validate_grid_spec(artifact.get("grid"))
    if bbox is None or grid is None:
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model has invalid 'training_region_bbox' or 'grid' specification.",
        )

    is_synthetic = artifact.get("is_synthetic")
    recommended_for_ml = artifact.get("recommended_for_ml_mode")
    if not isinstance(is_synthetic, bool) or not isinstance(recommended_for_ml, bool):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model 'is_synthetic' and 'recommended_for_ml_mode' must be booleans.",
        )

    environment = os.getenv("ENVIRONMENT", "").strip().lower()
    if is_synthetic and environment != "test":
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="rejected_synthetic",
            error=f"Synthetic cell model artifacts (is_synthetic=True) are refused outside ENVIRONMENT=test (got {environment!r}).",
        )

    model_version = artifact.get("model_version")
    cell_system = artifact.get("cell_system")
    features_as_of = artifact.get("features_as_of")
    data_period = artifact.get("data_period")
    data_source = artifact.get("data_source")
    if not all(
        isinstance(v, str) and v.strip()
        for v in (model_version, cell_system, features_as_of, data_period, data_source)
    ):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model metadata strings must be non-empty.",
        )

    covered_cells_raw = artifact.get("covered_cells")
    feature_store_raw = artifact.get("feature_store")
    if not isinstance(covered_cells_raw, (list, tuple, set, frozenset)) or not isinstance(
        feature_store_raw, dict
    ):
        return CellModelLoadResult(
            model=None,
            model_path=resolved,
            status="invalid_artifact",
            error="Cell model 'covered_cells' must be a collection and 'feature_store' must be a dict.",
        )

    metadata = CellModelMetadata(
        model_format=CELL_MODEL_CONTRACT,
        model_version=model_version.strip(),
        feature_names=tuple(raw_features),
        class_labels=tuple(raw_labels),
        training_region_bbox=bbox,
        grid=grid,
        cell_system=cell_system.strip(),
        covered_cells=frozenset(str(c) for c in covered_cells_raw),
        features_as_of=features_as_of.strip(),
        data_period=data_period.strip(),
        data_source=data_source.strip(),
        is_synthetic=is_synthetic,
        recommended_for_ml_mode=recommended_for_ml,
    )
    return CellModelLoadResult(
        model=candidate_model,
        model_path=resolved,
        status="loaded",
        error=None,
        metadata=metadata,
        feature_store=feature_store_raw,
    )


@lru_cache(maxsize=4)
def get_cached_cell_model(resolved_path_str: str, environment: str) -> CellModelLoadResult:
    """Caches validated cell-level model loading per (path, environment)."""
    _ = environment
    return load_cell_model(resolved_path_str)
