"""Contract tests for grid_cell_time_band_v1 (docs/ml/ML_CONTRACT.md).

Everything here uses SYNTHETIC test data; nothing measures real-world accuracy.
"""

import json
import math
import re
from pathlib import Path

import joblib
import pytest

from ml.src.config import CONTRACT_NAME, DEFAULT_GRID, RISK_CLASSES, TIME_BANDS, UNKNOWN
from ml.src.features import FEATURE_NAMES, store_from_dict, store_to_dict
from ml.src.grid import Grid
from ml.src.predict import clear_cache, predict_cell_risk

REPO = Path(__file__).resolve().parents[2]

# The exact 11 features, in order, as agreed in the contract. Changing this list
# is a contract change and must be coordinated with the backend.
CONTRACT_FEATURES = (
    "band_morning",
    "band_afternoon",
    "band_evening",
    "band_night",
    "reports_band_3m",
    "reports_band_12m",
    "reports_cell_all_bands_12m",
    "reports_neighbours_band_12m",
    "months_with_reports_band_12m",
    "verified_share_12m",
    "mean_severity_12m",
)
RESPONSE_KEYS = {"contract", "status", "model_version", "is_synthetic", "time_band", "features_as_of", "cells", "warnings"}
CELL_KEYS = {"cell_id", "risk_level", "class_probabilities", "insufficient_data", "reason", "warnings"}
STATUSES = {"OK", "MODEL_UNAVAILABLE", "OUT_OF_REGION", "INVALID_INPUT"}
LEVELS = set(RISK_CLASSES) | {UNKNOWN}


@pytest.fixture(autouse=True)
def _test_env(monkeypatch):
    # Synthetic models may only run under ENVIRONMENT=test (contract rule 3).
    monkeypatch.setenv("ENVIRONMENT", "test")
    clear_cache()
    yield
    clear_cache()


def _store(art):
    return store_from_dict(art["feature_store"])


def _haversine_m(lat1, lng1, lat2, lng2):
    r = 6_371_008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# --------------------------------------------------------------- 1. grid
def test_default_grid_is_500m_over_the_agreed_box():
    s = DEFAULT_GRID
    assert (s.min_lat, s.min_lng, s.max_lat, s.max_lng, s.cell_size_m) == (10.90, 76.88, 11.10, 77.08, 500.0)


def test_grid_ids_follow_RxxxCxxx_format_and_are_unique():
    g = Grid()
    ids = g.all_cell_ids()
    assert len(ids) == g.n_rows * g.n_cols == len(set(ids))
    assert all(re.fullmatch(r"R\d{3}C\d{3}", c) for c in ids)
    assert ids[0] == "R000C000" and g.parse_id(ids[-1]) == (g.n_rows - 1, g.n_cols - 1)


def test_cells_are_500m_squares_within_1_percent():
    g = Grid()
    for cid in ("R000C000", g.make_id(g.n_rows // 2, g.n_cols // 2), g.make_id(g.n_rows - 1, g.n_cols - 1)):
        a, b, c, d = g.cell_bounds(cid)
        height = _haversine_m(a, b, c, b)
        width = _haversine_m(a, b, a, d)
        assert abs(height - 500) / 500 < 0.01, (cid, height)
        assert abs(width - 500) / 500 < 0.01, (cid, width)


def test_row_counts_from_south_and_col_from_west():
    g = Grid()
    assert g.cell_for_point(10.9001, 76.8801) == "R000C000"
    r1, c1 = g.parse_id(g.cell_for_point(10.95, 76.95))
    r2, c2 = g.parse_id(g.cell_for_point(11.05, 77.05))
    assert r2 > r1 and c2 > c1


def test_grid_extent_covers_the_whole_box():
    g = Grid()
    a, b, c, d = g.extent
    s = g.spec
    assert a == s.min_lat and b == s.min_lng and c >= s.max_lat and d >= s.max_lng
    assert g.cell_for_point(s.max_lat - 1e-9, s.max_lng - 1e-9) is not None


# --------------------------------------------------------------- 2. features
def test_feature_names_and_order_match_contract(trained):
    _, art, _ = trained
    assert FEATURE_NAMES == CONTRACT_FEATURES
    assert tuple(art["feature_names"]) == CONTRACT_FEATURES
    assert art["model"].n_features_in_ == 11
    assert list(getattr(art["model"], "feature_names_in_", CONTRACT_FEATURES)) == list(CONTRACT_FEATURES)


def test_committed_feature_list_matches_code():
    fl = json.loads((REPO / "ml/reports/synthetic_demo/feature_list.json").read_text())
    assert tuple(fl["feature_names"]) == CONTRACT_FEATURES
    assert fl["contract"] == CONTRACT_NAME


def test_feature_store_is_plain_dict_with_all_features_and_coverage(trained):
    _, art, _ = trained
    fs = art["feature_store"]
    assert isinstance(fs, dict) and fs
    key, row = next(iter(fs.items()))
    assert isinstance(key, tuple) and len(key) == 2 and key[1] in TIME_BANDS
    assert set(row) == set(CONTRACT_FEATURES) | {"covered"}
    assert isinstance(row["covered"], bool)
    assert all(isinstance(row[f], float) for f in CONTRACT_FEATURES)
    # round trip
    assert store_to_dict(store_from_dict(fs)).keys() == fs.keys()


def test_band_one_hot_matches_the_band_key(trained):
    _, art, _ = trained
    col = {"MORNING": "band_morning", "AFTERNOON": "band_afternoon", "EVENING": "band_evening", "NIGHT": "band_night"}
    for (cell, band), row in list(art["feature_store"].items())[:200]:
        assert row[col[band]] == 1.0 and sum(row[c] for c in col.values()) == 1.0


# --------------------------------------------------------------- 3. schemas
def _check_schema(resp, n_cells):
    assert set(resp) == RESPONSE_KEYS
    assert resp["contract"] == CONTRACT_NAME and resp["status"] in STATUSES
    assert isinstance(resp["warnings"], list) and len(resp["cells"]) == n_cells
    for c in resp["cells"]:
        assert set(c) == CELL_KEYS
        assert c["risk_level"] in LEVELS
        assert c["class_probabilities"] is None             # no uncalibrated probabilities
        assert isinstance(c["insufficient_data"], bool)
        assert (c["risk_level"] == UNKNOWN) == c["insufficient_data"]
    json.dumps(resp)


def test_output_schema_for_every_status(trained, tmp_path):
    _, art, path = trained
    covered = _store(art).query("covered and band == 'EVENING'")["cell_id"].tolist()[:3]
    _check_schema(predict_cell_risk(covered, "EVENING", model_path=path), 3)                      # OK
    _check_schema(predict_cell_risk(["R999C999"], "EVENING", model_path=path), 1)                  # OUT_OF_REGION
    _check_schema(predict_cell_risk(["R000C000"], "DUSK", model_path=path), 1)                     # INVALID_INPUT
    _check_schema(predict_cell_risk(["R000C000"], "EVENING", model_path=str(tmp_path / "x")), 1)   # MODEL_UNAVAILABLE


def test_request_order_and_duplicates_are_preserved(trained):
    _, art, path = trained
    c = _store(art).query("covered")["cell_id"].iloc[0]
    resp = predict_cell_risk([c, "R999C999", c], "EVENING", model_path=path)
    assert [x["cell_id"] for x in resp["cells"]] == [c, "R999C999", c]


# --------------------------------------------------------------- 4. classes
def test_all_three_known_classes_are_reachable(trained):
    _, art, path = trained
    assert sorted(art["class_labels"]) == sorted(RISK_CLASSES)
    seen = set()
    s = _store(art)
    for band in TIME_BANDS:
        cells = s[(s["band"] == band) & s["covered"]]["cell_id"].tolist()
        seen |= {c["risk_level"] for c in predict_cell_risk(cells, band, model_path=path)["cells"]}
    assert set(RISK_CLASSES) <= seen, seen


@pytest.mark.parametrize("band", TIME_BANDS)
def test_missing_coverage_is_unknown_never_low_in_every_band(trained, tmp_path, band):
    _, art, _ = trained
    fs = {k: dict(v, covered=False) for k, v in art["feature_store"].items()}
    a = dict(art, feature_store=fs)
    p = tmp_path / f"nocover_{band}.joblib"
    joblib.dump(a, p)
    cells = sorted({k[0] for k in fs})[:50]
    resp = predict_cell_risk(cells, band, model_path=str(p))
    assert resp["status"] == "OK"
    assert {c["risk_level"] for c in resp["cells"]} == {UNKNOWN}
    assert all(c["reason"] == "insufficient_coverage" for c in resp["cells"])


def test_cells_with_no_reports_are_not_automatically_low(trained):
    """A covered cell with zero reports may be LOW only via the model, never by default;
    an UNcovered cell with zero reports must be UNKNOWN."""
    _, art, path = trained
    s = _store(art)
    zero_uncovered = s[(s["reports_cell_all_bands_12m"] == 0) & ~s["covered"]]
    if len(zero_uncovered):
        cells = zero_uncovered["cell_id"].head(20).tolist()
        band = zero_uncovered["band"].iloc[0]
        assert all(c["risk_level"] == UNKNOWN for c in predict_cell_risk(cells, band, model_path=path)["cells"])


# --------------------------------------------------------------- 5. regions and bad input
def test_out_of_region_coordinates_never_map_to_a_cell():
    g = Grid()
    for lat, lng in [(13.0827, 80.2707), (12.9716, 77.5946), (0.0, 0.0), (10.0, 76.0), (float("nan"), 77.0)]:
        assert g.cell_for_point(lat, lng) is None
    segs = g.cells_along_line([(11.0, 77.0), (11.0, 77.3)])   # leaves the box eastwards
    assert any(s["cell_id"] == "OUTSIDE_GRID" for s in segs)


@pytest.mark.parametrize("cells,band,status", [
    (None, "EVENING", "INVALID_INPUT"),
    ("R000C000", "EVENING", "INVALID_INPUT"),
    (["R000C000"], None, "INVALID_INPUT"),
    (["R000C000"], 3, "INVALID_INPUT"),
    (["R000C000"], "dusk", "INVALID_INPUT"),
    (["OUTSIDE_GRID", "R999C999", "W023"], "NIGHT", "OUT_OF_REGION"),
])
def test_invalid_and_out_of_region_inputs(trained, cells, band, status):
    _, _, path = trained
    resp = predict_cell_risk(cells, band, model_path=path)
    assert resp["status"] == status
    assert all(c["risk_level"] == UNKNOWN for c in resp["cells"])


def test_bad_items_inside_a_valid_list_become_unknown(trained):
    _, art, path = trained
    good = _store(art).query("covered")["cell_id"].iloc[0]
    resp = predict_cell_risk([good, None, 7, "", "OUTSIDE_GRID"], "EVENING", model_path=path)
    assert resp["status"] == "OK"
    assert resp["cells"][0]["risk_level"] in RISK_CLASSES
    assert [c["risk_level"] for c in resp["cells"][1:]] == [UNKNOWN] * 4


def test_empty_request_returns_ok_and_no_cells(trained):
    _, _, path = trained
    resp = predict_cell_risk([], "EVENING", model_path=path)
    assert resp["status"] == "OK" and resp["cells"] == []


# --------------------------------------------------------------- 6. time bands
@pytest.mark.parametrize("given,expected", [("MORNING", "MORNING"), ("afternoon", "AFTERNOON"),
                                            (" Evening ", "EVENING"), ("NIGHT", "NIGHT")])
def test_every_time_band_predicts_with_its_own_features(trained, given, expected):
    _, art, path = trained
    s = _store(art)
    rows = s[(s["band"] == expected) & s["covered"]].head(25)
    resp = predict_cell_risk(rows["cell_id"].tolist(), given, model_path=path)
    assert resp["status"] == "OK" and resp["time_band"] == expected
    direct = art["model"].predict(rows[list(FEATURE_NAMES)])
    assert [c["risk_level"] for c in resp["cells"]] == [str(x) for x in direct]


def test_band_changes_the_answer_somewhere(trained):
    """Different bands use different feature rows, so at least one cell's class differs."""
    _, art, path = trained
    s = _store(art)
    cells = sorted(set(s.query("covered")["cell_id"]))
    by_band = {b: [c["risk_level"] for c in predict_cell_risk(cells, b, model_path=path)["cells"]] for b in TIME_BANDS}
    assert len({tuple(v) for v in by_band.values()}) > 1


# --------------------------------------------------------------- 7. synthetic guard
def test_synthetic_model_refused_without_test_environment(trained, monkeypatch):
    _, art, path = trained
    monkeypatch.setenv("ENVIRONMENT", "development")
    clear_cache()
    c = _store(art).query("covered")["cell_id"].iloc[0]
    resp = predict_cell_risk([c], "EVENING", model_path=path)
    assert resp["status"] == "MODEL_UNAVAILABLE" and resp["cells"][0]["reason"] == "synthetic_model_refused"
