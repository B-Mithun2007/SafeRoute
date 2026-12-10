"""Prediction interface for the grid_cell_time_band_v1 contract.

    from ml.src.predict import predict_cell_risk
    result = predict_cell_risk(["R020C018", "R020C019"], "EVENING")

Guarantees
  * Never raises: every failure becomes a status the backend can act on.
  * A cell without data coverage is UNKNOWN (insufficient_data=True), never LOW_RISK.
  * A model trained on synthetic data is refused unless ENVIRONMENT=test or
    allow_synthetic=True (tests/demos only).
  * No numeric risk score; class_probabilities stay None until calibration is validated.
  * Loads the artifact once and caches it (reloads only if the file changes).
  * SECURITY: joblib uses pickle. Only load artifacts produced by ml/src/train.py.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Any, Dict, List, Optional, Sequence, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.tree import DecisionTreeClassifier

from ml.src.config import CONTRACT_NAME, DEFAULT_ARTIFACT_NAME, RISK_CLASSES, UNKNOWN
from ml.src.features import FEATURE_NAMES, store_from_dict
from ml.src.grid import Grid, grid_from_dict
from ml.src.time_bands import normalize_band

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MODEL_PATH = REPO_ROOT / "ml" / "models" / DEFAULT_ARTIFACT_NAME
MODEL_PATH_ENV = "ML_CELL_MODEL_PATH"
STALE_AFTER_MONTHS = 6

REQUIRED_KEYS = (
    "model_format", "model", "feature_names", "class_labels", "model_version",
    "training_region_bbox", "grid", "covered_cells", "feature_store", "features_as_of",
    "data_period", "data_source", "is_synthetic",
)

STATUS_OK = "OK"
STATUS_MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE"
STATUS_OUT_OF_REGION = "OUT_OF_REGION"
STATUS_INVALID_INPUT = "INVALID_INPUT"


class ArtifactError(Exception):
    pass


_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_lock = Lock()


def resolve_model_path(model_path: Optional[str] = None) -> Path:
    raw = model_path or os.getenv(MODEL_PATH_ENV) or str(DEFAULT_MODEL_PATH)
    p = Path(raw)
    return p if p.is_absolute() else REPO_ROOT / p


def validate_artifact(art: Any) -> None:
    if not isinstance(art, dict):
        raise ArtifactError("Artifact is not a dict.")
    missing = [k for k in REQUIRED_KEYS if k not in art]
    if missing:
        raise ArtifactError(f"Artifact missing keys: {missing}")
    if art["model_format"] != CONTRACT_NAME:
        raise ArtifactError(f"model_format {art['model_format']!r} != {CONTRACT_NAME!r}")
    m = art["model"]
    if not isinstance(m, DecisionTreeClassifier) or not hasattr(m, "tree_"):
        raise ArtifactError("model is not a fitted DecisionTreeClassifier.")
    if tuple(art["feature_names"]) != FEATURE_NAMES:
        raise ArtifactError("feature_names do not match this code's FEATURE_NAMES.")
    labels = [str(c) for c in m.classes_]
    if labels != list(art["class_labels"]) or not set(labels) <= set(RISK_CLASSES):
        raise ArtifactError(f"class_labels invalid: {art['class_labels']}")
    if not isinstance(art["is_synthetic"], bool):
        raise ArtifactError("is_synthetic must be a bool.")
    if not isinstance(art["feature_store"], (dict, pd.DataFrame)):
        raise ArtifactError("feature_store must be a dict (contract v1.1).")


def load_artifact(model_path: Optional[str] = None) -> Dict[str, Any]:
    """Load + validate once; cached until the file's modification time changes."""
    path = resolve_model_path(model_path)
    if not path.is_file():
        raise ArtifactError(f"Model file not found: {path}")
    mtime = path.stat().st_mtime
    key = str(path)
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] == mtime:
            return hit[1]
        art = joblib.load(path)
        validate_artifact(art)
        store = store_from_dict(art["feature_store"])
        art["_index"] = {(r.cell_id, r.band): i for i, r in enumerate(store[["cell_id", "band"]].itertuples(index=False))}
        art["_store"] = store
        art["_grid"] = grid_from_dict(art["grid"])
        _cache[key] = (mtime, art)
        return art


def clear_cache() -> None:
    with _lock:
        _cache.clear()


def _synthetic_allowed(allow_synthetic: bool) -> bool:
    return allow_synthetic or os.getenv("ENVIRONMENT", "").strip().lower() == "test"


def _months_between(a: str, b: str) -> int:
    pa, pb = pd.Period(a, "M"), pd.Period(b, "M")
    return (pb - pa).n


def _unknown(cell_id: Any, reason: str, warning: str) -> Dict[str, Any]:
    return {"cell_id": cell_id, "risk_level": UNKNOWN, "class_probabilities": None,
            "insufficient_data": True, "reason": reason, "warnings": [warning]}


def predict_cell_risk(
    cells: Sequence[str],
    time_band: str,
    model_path: Optional[str] = None,
    allow_synthetic: bool = False,
) -> Dict[str, Any]:
    """Risk class per cell for one time band. See docs/ml/ML_CONTRACT.md."""
    base: Dict[str, Any] = {
        "contract": CONTRACT_NAME,
        "status": STATUS_OK,
        "model_version": None,
        "is_synthetic": None,
        "time_band": time_band,
        "features_as_of": None,
        "cells": [],
        "warnings": [],
    }
    # --- input validation ---------------------------------------------------
    band = normalize_band(time_band)
    if isinstance(cells, str) or not isinstance(cells, (list, tuple)):
        base.update(status=STATUS_INVALID_INPUT, warnings=["cells must be a list of cell id strings."])
        return base
    if band is None:
        base.update(status=STATUS_INVALID_INPUT, warnings=[f"Unknown time_band {time_band!r}; use MORNING, AFTERNOON, EVENING or NIGHT."])
        base["cells"] = [_unknown(c, "invalid_time_band", "Time band invalid.") for c in cells]
        return base
    base["time_band"] = band

    # --- model --------------------------------------------------------------
    try:
        art = load_artifact(model_path)
    except Exception as exc:  # missing file, unpickling error, schema mismatch
        base.update(status=STATUS_MODEL_UNAVAILABLE, warnings=[f"Model unavailable: {exc}"])
        base["cells"] = [_unknown(c, "model_unavailable", "Use the rule-based scorer.") for c in cells]
        return base
    base.update(model_version=art["model_version"], is_synthetic=art["is_synthetic"], features_as_of=art["features_as_of"])
    if art["is_synthetic"] and not _synthetic_allowed(allow_synthetic):
        base.update(status=STATUS_MODEL_UNAVAILABLE,
                    warnings=["Model was trained on SYNTHETIC test data and is refused outside ENVIRONMENT=test."])
        base["cells"] = [_unknown(c, "synthetic_model_refused", "Use the rule-based scorer.") for c in cells]
        return base
    if art["is_synthetic"]:
        base["warnings"].append("SYNTHETIC MODEL - test/demo output only, not real-world risk.")
    if not art.get("recommended_for_ml_mode", False):
        base["warnings"].append("Model did not meet the ML-mode bar (baselines/overfitting/synthetic); backend should keep rule-based mode.")
    try:
        now_m = datetime.now(timezone.utc).strftime("%Y-%m")
        age = _months_between(art["features_as_of"], now_m)
        if age > STALE_AFTER_MONTHS:
            base["warnings"].append(f"Features are {age} months old (as of {art['features_as_of']}); retrain with recent data.")
    except Exception:
        pass

    # --- per-cell -----------------------------------------------------------
    try:
        grid: Grid = art["_grid"]
        idx = art["_index"]
        store: pd.DataFrame = art["_store"]
        model: DecisionTreeClassifier = art["model"]
        results: List[Optional[Dict[str, Any]]] = []
        rows, positions = [], []
        in_region = 0
        for i, cid in enumerate(cells):
            if not isinstance(cid, str):
                results.append(_unknown(cid, "invalid_cell_id", "Cell id must be a string."))
                continue
            key = idx.get((cid, band))
            if key is None:
                reason = "outside_training_region" if (art.get("cell_system") != "grid" or grid.parse_id(cid) is not None) else "invalid_cell_id"
                results.append(_unknown(cid, reason, "Cell not in the model's training region." if reason != "invalid_cell_id" else "Not a valid cell id."))
                continue
            in_region += 1
            if not bool(store.at[key, "covered"]):
                results.append(_unknown(cid, "insufficient_coverage", "Not enough data for this cell; risk is unknown (not low)."))
                continue
            results.append(None)
            rows.append(key)
            positions.append(i)
        if rows:
            X = store.loc[rows, list(FEATURE_NAMES)]
            preds = model.predict(X)
            for pos, label in zip(positions, preds):
                results[pos] = {"cell_id": cells[pos], "risk_level": str(label), "class_probabilities": None,
                                "insufficient_data": False, "reason": None, "warnings": []}
        base["cells"] = results
        if in_region == 0 and len(cells) > 0:
            base["status"] = STATUS_OUT_OF_REGION
            base["warnings"].append("None of the cells are in the model's training region; use the rule-based scorer.")
        return base
    except Exception as exc:  # defensive: never raise to the backend
        base.update(status=STATUS_MODEL_UNAVAILABLE, warnings=base["warnings"] + [f"Prediction failed: {exc}"])
        base["cells"] = [_unknown(c, "prediction_failed", "Use the rule-based scorer.") for c in cells]
        return base


def write_sample_prediction(model_path: str, out_path: Path, time_band: str = "EVENING") -> str:
    """Writes a sample prediction JSON covering every outcome type."""
    art = load_artifact(model_path)
    store = art["_store"]
    sb = store[store["band"] == time_band]
    covered = sb[sb["covered"]]
    picks: List[str] = []
    if len(covered):
        preds = art["model"].predict(covered[list(FEATURE_NAMES)])
        for lab in RISK_CLASSES:
            hit = covered["cell_id"][preds == lab]
            if len(hit):
                picks.append(str(hit.iloc[0]))
    unc = sb[~sb["covered"]]
    if len(unc):
        picks.append(str(unc["cell_id"].iloc[0]))
    picks += ["R999C999", "W-NOT-A-CELL"]
    res = predict_cell_risk(picks, time_band, model_path=model_path, allow_synthetic=art["is_synthetic"])
    sample = {
        "_note": ("SYNTHETIC MODEL - illustrates the response format only; not real risk."
                  if art["is_synthetic"] else "Sample prediction from the trained model."),
        "request": {"cells": picks, "time_band": time_band},
        "response": res,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(sample, indent=2, default=str), encoding="utf-8")
    return str(out_path)
