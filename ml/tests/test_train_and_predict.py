import json

import joblib
import numpy as np
import pandas as pd
import pytest

from ml.src.config import CONTRACT_NAME, RISK_CLASSES
from ml.src.features import FEATURE_NAMES, store_from_dict, store_to_dict
from ml.src.predict import clear_cache, predict_cell_risk
from ml.src.train import run, save_outputs, time_folds

from .conftest import LENIENT


# ----------------------------------------------------------------- training
def test_training_produces_flagged_synthetic_artifact(trained):
    summary, art, _ = trained
    assert art["model_format"] == CONTRACT_NAME
    assert art["is_synthetic"] is True and art["recommended_for_ml_mode"] is False
    assert art["model_version"].endswith("-SYNTHETIC")
    assert set(art["class_labels"]) <= set(RISK_CLASSES)
    assert art["feature_names"] == list(FEATURE_NAMES)
    assert len(art["training_region_bbox"]) == 4
    for key in ("data_period", "data_source", "label_thresholds", "covered_cells", "feature_store"):
        assert key in art
    # metrics exist and are real numbers computed on held-out rows
    assert 0.0 <= summary["test"]["macro_f1"] <= 1.0
    assert summary["test"]["confusion_matrix"]["labels"] == list(RISK_CLASSES)
    assert "majority" in " ".join(summary["baselines"])


def test_time_folds_respect_gap():
    for tr, va in time_folds(range(11, 50), 4, gap=3):
        assert max(tr) + 3 < min(va)


def test_synthetic_input_needs_explicit_flag(synthetic_points, small_grid):
    with pytest.raises(ValueError):
        run(points=synthetic_points, source_name="x", grid=small_grid, rules=LENIENT)


def test_short_history_is_reported_as_insufficient(synthetic_points, small_grid, tmp_path):
    short = synthetic_points[synthetic_points["occurred_at"].astype(str).str.startswith("2024")]
    summary, art = run(points=short, source_name="SYNTHETIC short", allow_synthetic=True, grid=small_grid, rules=LENIENT)
    assert summary["status"] == "INSUFFICIENT_DATA" and art is None
    assert any("months" in r for r in summary["reasons"])
    paths = save_outputs(summary, art, tmp_path / "models", tmp_path / "rep")
    assert "model" not in paths                                       # nothing saved
    assert "INSUFFICIENT_DATA" in (tmp_path / "rep" / "evaluation_report.md").read_text()


def test_source_name_required(synthetic_points, small_grid):
    with pytest.raises(ValueError):
        run(points=synthetic_points, source_name="", allow_synthetic=True, grid=small_grid)


# --------------------------------------------------------------- prediction
@pytest.fixture(autouse=True)
def _fresh_cache(monkeypatch):
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    clear_cache()
    yield
    clear_cache()


def _covered_and_uncovered(art, band="EVENING"):
    s = store_from_dict(art["feature_store"])
    s = s[s["band"] == band]
    return s[s["covered"]]["cell_id"].tolist(), s[~s["covered"]]["cell_id"].tolist()


def test_synthetic_model_refused_outside_test(trained):
    _, art, path = trained
    cov, _ = _covered_and_uncovered(art)
    r = predict_cell_risk(cov[:2], "EVENING", model_path=path)
    assert r["status"] == "MODEL_UNAVAILABLE"
    assert all(c["risk_level"] == "UNKNOWN" for c in r["cells"])


def test_synthetic_model_allowed_with_environment_test(trained, monkeypatch):
    _, art, path = trained
    monkeypatch.setenv("ENVIRONMENT", "test")
    cov, _ = _covered_and_uncovered(art)
    r = predict_cell_risk(cov[:3], "evening", model_path=path)
    assert r["status"] == "OK" and r["time_band"] == "EVENING"
    assert all(c["risk_level"] in RISK_CLASSES for c in r["cells"])
    assert any("SYNTHETIC" in w for w in r["warnings"])


def test_uncovered_cells_are_unknown_never_low(trained, tmp_path):
    _, art, _ = trained
    # Mark the cells the model would call LOW_RISK as uncovered: they must become UNKNOWN.
    a = dict(art)
    store = store_from_dict(art["feature_store"])
    ev = store["band"] == "EVENING"
    low = store[ev & store["covered"]]
    low_cells = low["cell_id"][art["model"].predict(low[list(FEATURE_NAMES)]) == "LOW_RISK"].tolist()[:5]
    assert low_cells, "fixture should have cells predicted LOW_RISK"
    store.loc[store["cell_id"].isin(low_cells), "covered"] = False
    a["feature_store"] = store_to_dict(store)
    p = tmp_path / "uncovered.joblib"
    joblib.dump(a, p)
    unc = low_cells
    r = predict_cell_risk(unc, "EVENING", model_path=str(p), allow_synthetic=True)
    for c in r["cells"]:
        assert c["risk_level"] == "UNKNOWN" and c["insufficient_data"] is True
        assert c["reason"] == "insufficient_coverage"


def test_no_numeric_score_or_probabilities(trained):
    _, art, path = trained
    cov, _ = _covered_and_uncovered(art)
    r = predict_cell_risk(cov[:5], "NIGHT", model_path=path, allow_synthetic=True)
    for c in r["cells"]:
        assert c["class_probabilities"] is None
        assert "risk_score" not in c and "safety_score" not in c


def test_out_of_region_and_invalid_inputs(trained):
    _, _, path = trained
    r = predict_cell_risk(["R999C999"], "EVENING", model_path=path, allow_synthetic=True)
    assert r["status"] == "OUT_OF_REGION" and r["cells"][0]["risk_level"] == "UNKNOWN"
    assert predict_cell_risk(["R000C000"], "dusk", model_path=path)["status"] == "INVALID_INPUT"
    assert predict_cell_risk("R000C000", "EVENING", model_path=path)["status"] == "INVALID_INPUT"
    r = predict_cell_risk([None, 42, "garbage"], "EVENING", model_path=path, allow_synthetic=True)
    assert [c["risk_level"] for c in r["cells"]] == ["UNKNOWN"] * 3


def test_missing_or_tampered_model_never_raises(trained, tmp_path):
    r = predict_cell_risk(["R000C000"], "EVENING", model_path=str(tmp_path / "nope.joblib"))
    assert r["status"] == "MODEL_UNAVAILABLE"
    _, art, _ = trained
    bad = dict(art)
    bad["model_format"] = "route_level_v1"
    p = tmp_path / "bad.joblib"
    joblib.dump(bad, p)
    assert predict_cell_risk(["R000C000"], "EVENING", model_path=str(p))["status"] == "MODEL_UNAVAILABLE"
    bad2 = dict(art)
    bad2["class_labels"] = ["0", "1", "2"]
    joblib.dump(bad2, p)
    clear_cache()
    assert predict_cell_risk(["R000C000"], "EVENING", model_path=str(p))["status"] == "MODEL_UNAVAILABLE"


def test_output_is_json_serialisable(trained):
    _, art, path = trained
    cov, unc = _covered_and_uncovered(art)
    r = predict_cell_risk(cov[:2] + unc[:1], "MORNING", model_path=path, allow_synthetic=True)
    json.dumps(r)
