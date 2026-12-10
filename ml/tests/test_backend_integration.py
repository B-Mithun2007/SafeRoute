"""Runs a REAL artifact produced by ml/src/train.py through the backend's own
cell_model_loader.py and cell_aggregator.py (read-only: no backend file is changed).

Skipped automatically when the backend package or its dependencies are missing,
so the ML suite still runs on its own. Uses SYNTHETIC data only.

Tests marked xfail(strict=True) document known backend-side issues from the
integration review. They will start "XPASS -> fail" once the backend fixes them,
which is the signal to remove the marker.
"""

import random
import sys
from datetime import datetime, timezone
from pathlib import Path

import joblib
import pytest

REPO = Path(__file__).resolve().parents[2]
BACKEND = REPO / "backend"
if BACKEND.is_dir() and str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

loader = pytest.importorskip("app.services.cell_model_loader", reason="backend not available")
aggregator = pytest.importorskip("app.services.cell_aggregator", reason="backend not available")
route_schema = pytest.importorskip("app.schemas.route", reason="backend not available")

from ml.src.config import RISK_CLASSES, TIME_BANDS, UNKNOWN  # noqa: E402
from ml.src.features import FEATURE_NAMES, store_from_dict, store_to_dict  # noqa: E402
from ml.src.grid import Grid  # noqa: E402
from ml.src.predict import clear_cache, predict_cell_risk  # noqa: E402
from ml.src.time_bands import band_for_datetime  # noqa: E402

Coordinates = route_schema.Coordinates


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "test")
    clear_cache()
    loader.get_cached_cell_model.cache_clear()
    yield
    clear_cache()
    loader.get_cached_cell_model.cache_clear()


def _store(art):
    return store_from_dict(art["feature_store"])


def _coords(points):
    return [Coordinates(latitude=a, longitude=b) for a, b in points]


# --------------------------------------------------------------- loader
def test_backend_loader_accepts_real_ml_artifact(trained):
    _, art, path = trained
    r = loader.load_cell_model(path)
    assert r.status == "loaded", r.error
    m = r.metadata
    assert m.model_format == "grid_cell_time_band_v1"
    assert m.feature_names == tuple(FEATURE_NAMES)
    assert set(m.class_labels) == set(RISK_CLASSES)
    assert m.is_synthetic is True and m.recommended_for_ml_mode is False
    assert (m.grid.min_lat, m.grid.min_lng, m.grid.cell_size_m) == (art["grid"]["min_lat"], art["grid"]["min_lng"], 500.0)
    assert m.training_region_bbox == tuple(art["training_region_bbox"])


def test_backend_loader_refuses_synthetic_outside_test(trained, monkeypatch):
    _, _, path = trained
    monkeypatch.setenv("ENVIRONMENT", "development")
    assert loader.load_cell_model(path).status == "rejected_synthetic"


def test_backend_loader_rejects_pre_v1_1_dataframe_store(trained, tmp_path):
    """Documents why contract v1.1 switched feature_store to a dict."""
    _, art, _ = trained
    old = dict(art, feature_store=_store(art))
    p = tmp_path / "old.joblib"
    joblib.dump(old, p)
    assert loader.load_cell_model(str(p)).status == "invalid_artifact"


# --------------------------------------------------------------- grid
def test_backend_grid_matches_ml_grid_on_random_routes():
    g = Grid()
    cfg = loader.CellGridConfig(**g.spec.as_dict())
    rnd = random.Random(7)
    for _ in range(500):
        a = (rnd.uniform(10.88, 11.12), rnd.uniform(76.86, 77.10))
        pts = [a] + [(a[0] + rnd.uniform(-0.02, 0.02), a[1] + rnd.uniform(-0.02, 0.02)) for _ in range(3)]
        ml = {s["cell_id"]: s["share"] for s in g.cells_along_line(pts)}
        be = {s.cell_id: s.share for s in aggregator.compute_cells_along_route(_coords(pts), cfg)}
        assert ml.keys() == be.keys()
        assert all(abs(ml[k] - be[k]) < 1e-3 for k in ml)


# --------------------------------------------------------------- prediction through the backend
def test_backend_prediction_matches_ml_predict(trained):
    _, art, path = trained
    r = loader.load_cell_model(path)
    s = _store(art)
    for band in TIME_BANDS:
        cells = s[s["band"] == band]["cell_id"].tolist()[:60]
        be = aggregator.predict_cells_from_loaded_artifact(r, cells, band)
        ml = {c["cell_id"]: c["risk_level"] for c in predict_cell_risk(cells, band, model_path=path)["cells"]}
        assert be == ml


def test_route_aggregation_with_real_predictions(trained):
    _, art, path = trained
    r = loader.load_cell_model(path)
    from ml.src.grid import grid_from_dict
    g = grid_from_dict(art["grid"])
    a, b, c, d = g.extent
    route = [(a + 0.2 * (c - a), b + 0.2 * (d - b)), (a + 0.8 * (c - a), b + 0.8 * (d - b))]
    shares = aggregator.compute_cells_along_route(_coords(route), r.metadata.grid)
    preds = aggregator.predict_cells_from_loaded_artifact(r, [s.cell_id for s in shares], "EVENING")
    agg = aggregator.aggregate_cell_risk(shares, preds)
    assert agg.risk_level in set(RISK_CLASSES) | {UNKNOWN}
    assert 0.0 <= agg.unknown_share <= 1.0


def test_route_mostly_outside_region_is_unknown(trained):
    _, art, path = trained
    r = loader.load_cell_model(path)
    from ml.src.grid import grid_from_dict
    a, b, c, d = grid_from_dict(art["grid"]).extent
    route = [(a + 0.01 * (c - a), b + 0.5 * (d - b)), (a - 3 * (c - a), b + 0.5 * (d - b))]  # runs far south
    shares = aggregator.compute_cells_along_route(_coords(route), r.metadata.grid)
    preds = aggregator.predict_cells_from_loaded_artifact(r, [s.cell_id for s in shares if s.cell_id != "OUTSIDE_GRID"], "NIGHT")
    assert aggregator.aggregate_cell_risk(shares, preds).risk_level == UNKNOWN


def test_uncovered_cells_stay_unknown_through_backend(trained, tmp_path):
    _, art, _ = trained
    fs = {k: dict(v, covered=False) for k, v in art["feature_store"].items()}
    a = dict(art, feature_store=fs, covered_cells=[])
    p = tmp_path / "nocover.joblib"
    joblib.dump(a, p)
    r = loader.load_cell_model(str(p))
    cells = sorted({k[0] for k in fs})[:40]
    preds = aggregator.predict_cells_from_loaded_artifact(r, cells, "EVENING")
    assert set(preds.values()) == {UNKNOWN}


# --------------------------------------------------------------- known backend issues (review d129b84)
@pytest.mark.xfail(strict=True, reason="Backend issue C: fallback predictor ignores per-band 'covered' flag")
def test_backend_fallback_respects_per_band_coverage(trained, tmp_path, monkeypatch):
    _, art, _ = trained
    fs = dict(art["feature_store"])
    cell = next(k[0] for k, v in fs.items() if v["covered"] and k[1] == "EVENING")
    fs[(cell, "EVENING")] = dict(fs[(cell, "EVENING")], covered=False)   # e.g. a suppressed month
    p = tmp_path / "band_cov.joblib"
    joblib.dump(dict(art, feature_store=fs), p)
    r = loader.load_cell_model(str(p))
    monkeypatch.setitem(sys.modules, "ml.src.predict", None)   # simulate `ml` not importable (as at runtime)
    preds = aggregator.predict_cells_from_loaded_artifact(r, [cell], "EVENING")
    assert preds[cell] == UNKNOWN


@pytest.mark.xfail(strict=True, reason="Backend issue B: get_time_band uses UTC and ends EVENING at 22:00")
def test_backend_time_band_matches_contract_in_ist():
    scorer = pytest.importorskip("app.services.safety_scorer")
    for utc_hour, utc_min in [(14, 30), (17, 0), (0, 45), (19, 0)]:   # 20:00, 22:30, 06:15, 00:30 IST
        t = datetime(2026, 12, 10, utc_hour, utc_min, tzinfo=timezone.utc)
        assert scorer.get_time_band(t) == band_for_datetime(t)
