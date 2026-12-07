"""Tests for ML Contract v1.0 integration: ELEVATED_RISK retirement, cell loader,
500m route aggregation, and ENVIRONMENT=test ML safety guard."""

import os
import tempfile
import typing
import unittest
from pathlib import Path
from unittest.mock import patch

import joblib
import numpy as np
from sklearn.tree import DecisionTreeClassifier

from app.schemas.route import Coordinates, RiskLevel
from app.services.cell_aggregator import (
    CellSegmentShare,
    OUTSIDE_GRID_CELL_ID,
    aggregate_cell_risk,
    compute_cells_along_route,
)
from app.services.cell_model_loader import (
    CELL_MODEL_CONTRACT,
    CellGridConfig,
    load_cell_model,
    resolve_cell_model_path,
)
from app.services.model_loader import REPO_ROOT, VALID_RISK_CLASS_LABELS
from app.services.safety_scorer import (
    SafetyScorer,
    is_ml_environment_enabled,
    map_risk_score_to_level,
)
from app.services.spatial_service import SpatialAssessment


def _make_assessment(**overrides) -> SpatialAssessment:
    defaults = dict(
        incident_count=0,
        verified_incident_count=0,
        unverified_incident_count=0,
        average_incident_severity=None,
        latest_incident_at=None,
        intersecting_safety_zone_count=0,
        average_safety_zone_score=None,
        safety_zone_coverage_ratio=0.0,
        has_incident_data=False,
        has_safety_zone_data=False,
        has_lighting_data=False,
        well_lit_segments_ratio=None,
        recent_reports_30d=0,
    )
    defaults.update(overrides)
    return SpatialAssessment(**defaults)


def _build_cell_artifact(
    is_synthetic: bool = True,
    recommended_for_ml_mode: bool = False,
    model_format: str = CELL_MODEL_CONTRACT,
) -> dict:
    clf = DecisionTreeClassifier(random_state=0)
    x = np.array([[0.0, 0.0], [10.0, 5.0]], dtype=np.float64)
    y = np.array(["LOW_RISK", "HIGH_RISK"])
    clf.fit(x, y)

    grid = CellGridConfig(min_lat=10.90, min_lng=76.88, max_lat=11.10, max_lng=77.08, cell_size_m=500.0)
    coords = [
        Coordinates(latitude=11.0168, longitude=76.9558),
        Coordinates(latitude=11.0220, longitude=76.9600),
    ]
    shares = compute_cells_along_route(coords, grid)
    covered = [s.cell_id for s in shares if s.cell_id != OUTSIDE_GRID_CELL_ID]
    feature_store = {(cid, "EVENING"): [10.0, 5.0] for cid in covered}

    return {
        "model_format": model_format,
        "model": clf,
        "feature_names": ["incident_count_long", "severity_mean"],
        "class_labels": [str(c) for c in clf.classes_],
        "model_version": "cart-cbe-20261206-test-SYNTHETIC" if is_synthetic else "cart-cbe-20261206-real",
        "training_region_bbox": (10.90, 76.88, 11.10, 77.08),
        "grid": {
            "min_lat": 10.90,
            "min_lng": 76.88,
            "max_lat": 11.10,
            "max_lng": 77.08,
            "cell_size_m": 500.0,
        },
        "cell_system": "grid_500m",
        "covered_cells": covered,
        "feature_store": feature_store,
        "features_as_of": "2025-12",
        "data_period": "2024-01_to_2025-12",
        "data_source": "synthetic_test" if is_synthetic else "official_record",
        "source_types": ["synthetic_test"] if is_synthetic else ["official_record"],
        "is_synthetic": is_synthetic,
        "recommended_for_ml_mode": recommended_for_ml_mode,
    }


class TestElevatedRiskRetired(unittest.TestCase):
    def test_elevated_risk_absent_from_schema_and_labels(self) -> None:
        allowed = set(typing.get_args(RiskLevel))
        self.assertEqual(allowed, {"LOW_RISK", "MODERATE_RISK", "HIGH_RISK", "UNKNOWN"})
        self.assertNotIn("ELEVATED_RISK", allowed)
        self.assertEqual(VALID_RISK_CLASS_LABELS, frozenset({"LOW_RISK", "MODERATE_RISK", "HIGH_RISK"}))

    def test_old_50_to_75_band_maps_to_high_risk(self) -> None:
        self.assertEqual(map_risk_score_to_level(0.0), "LOW_RISK")
        self.assertEqual(map_risk_score_to_level(24.9), "LOW_RISK")
        self.assertEqual(map_risk_score_to_level(25.0), "MODERATE_RISK")
        self.assertEqual(map_risk_score_to_level(49.9), "MODERATE_RISK")
        self.assertEqual(map_risk_score_to_level(50.0), "HIGH_RISK")
        self.assertEqual(map_risk_score_to_level(62.5), "HIGH_RISK")
        self.assertEqual(map_risk_score_to_level(74.9), "HIGH_RISK")
        self.assertEqual(map_risk_score_to_level(75.0), "HIGH_RISK")


class TestCellModelLoader(unittest.TestCase):
    def test_default_cell_model_path_and_env_override(self) -> None:
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("ML_CELL_MODEL_PATH", None)
            self.assertEqual(
                resolve_cell_model_path(),
                REPO_ROOT / "ml/models/cell_risk_model.joblib",
            )
        with patch.dict(os.environ, {"ML_CELL_MODEL_PATH": "ml/models/custom_cell.joblib"}):
            self.assertEqual(
                resolve_cell_model_path(),
                REPO_ROOT / "ml/models/custom_cell.joblib",
            )

    def test_missing_and_invalid_cell_artifacts_rejected(self) -> None:
        missing = load_cell_model("ml/models/does_not_exist_cell.joblib")
        self.assertEqual(missing.status, "missing")
        self.assertIsNone(missing.model)

        with tempfile.TemporaryDirectory() as tmpdir:
            bad_fmt = Path(tmpdir) / "bad_fmt.joblib"
            joblib.dump(_build_cell_artifact(model_format="route_level_v1"), bad_fmt)
            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                res_fmt = load_cell_model(str(bad_fmt))
            self.assertEqual(res_fmt.status, "incompatible_schema")
            self.assertIsNone(res_fmt.model)

            bad_grid = Path(tmpdir) / "bad_grid.joblib"
            art = _build_cell_artifact()
            art["grid"] = {"min_lat": 10.9}  # missing keys
            joblib.dump(art, bad_grid)
            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                res_grid = load_cell_model(str(bad_grid))
            self.assertEqual(res_grid.status, "invalid_artifact")
            self.assertIsNone(res_grid.model)

    def test_synthetic_cell_model_refused_outside_test_environment(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "cell.SYNTHETIC_TEST.joblib"
            joblib.dump(_build_cell_artifact(is_synthetic=True), path)

            for env_val in ("", "development", "production", "staging"):
                with patch.dict(os.environ, {"ENVIRONMENT": env_val}):
                    res = load_cell_model(str(path))
                    self.assertEqual(res.status, "rejected_synthetic")
                    self.assertIsNone(res.model)

            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                res_ok = load_cell_model(str(path))
                self.assertEqual(res_ok.status, "loaded")
                self.assertIsNotNone(res_ok.model)


class TestMLEnvironmentProtection(unittest.TestCase):
    def test_ml_disabled_unless_environment_is_test(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "cell_real.joblib"
            joblib.dump(_build_cell_artifact(is_synthetic=False, recommended_for_ml_mode=True), path)

            coords = [
                Coordinates(latitude=11.0168, longitude=76.9558),
                Coordinates(latitude=11.0220, longitude=76.9600),
            ]
            assessment = _make_assessment(
                incident_count=1,
                verified_incident_count=1,
                average_incident_severity=2.0,
                has_incident_data=True,
            )

            for env_val in ("", "development", "production", "invalid_env"):
                with patch.dict(os.environ, {"ENVIRONMENT": env_val}):
                    self.assertFalse(is_ml_environment_enabled())
                    scorer = SafetyScorer(cell_model_path=str(path), enable_ml=True)
                    self.assertIsNone(scorer.loaded_cell_model)
                    res = scorer.score_route(assessment, route_coordinates=coords, time_band="EVENING")
                    self.assertEqual(res.scoring_mode, "RULE_BASED")

            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                self.assertTrue(is_ml_environment_enabled())
                scorer = SafetyScorer(cell_model_path=str(path), enable_ml=True)
                self.assertIsNotNone(scorer.loaded_cell_model)
                res = scorer.score_route(assessment, route_coordinates=coords, time_band="EVENING")
                self.assertEqual(res.scoring_mode, "ML")
                self.assertEqual(res.risk_level, "HIGH_RISK")
                self.assertIsNone(res.risk_score)
                self.assertIsNone(res.safety_score)


class TestRouteRiskAggregation(unittest.TestCase):
    def test_10_percent_qualifying_threshold(self) -> None:
        shares = [
            CellSegmentShare("R001C001", 920.0, 0.92),
            CellSegmentShare("R001C002", 80.0, 0.08),  # < 10%, should NOT qualify
        ]
        preds = {"R001C001": "LOW_RISK", "R001C002": "HIGH_RISK"}
        res = aggregate_cell_risk(shares, preds)
        self.assertEqual(res.risk_level, "LOW_RISK")
        self.assertEqual(res.qualifying_cell_count, 1)

        # At exact 10%, cell qualifies and worst risk wins
        shares_10 = [
            CellSegmentShare("R001C001", 900.0, 0.90),
            CellSegmentShare("R001C002", 100.0, 0.10),
        ]
        res_10 = aggregate_cell_risk(shares_10, preds)
        self.assertEqual(res_10.risk_level, "HIGH_RISK")
        self.assertEqual(res_10.qualifying_cell_count, 2)

    def test_unknown_share_above_30_percent_returns_unknown(self) -> None:
        shares = [
            CellSegmentShare("R001C001", 650.0, 0.65),
            CellSegmentShare("R001C002", 200.0, 0.20),
            CellSegmentShare(OUTSIDE_GRID_CELL_ID, 150.0, 0.15),
        ]
        # R001C002 is UNKNOWN (0.20) + OUTSIDE_GRID (0.15) = 0.35 > 0.30
        preds = {"R001C001": "LOW_RISK", "R001C002": "UNKNOWN"}
        res = aggregate_cell_risk(shares, preds)
        self.assertEqual(res.risk_level, "UNKNOWN")
        self.assertGreater(res.unknown_share, 0.30)

    def test_no_qualifying_cells_returns_unknown(self) -> None:
        # 12 tiny cells each < 10%
        shares = [CellSegmentShare(f"R001C{i:03d}", 83.3, 1.0 / 12.0) for i in range(12)]
        preds = {f"R001C{i:03d}": "LOW_RISK" for i in range(12)}
        res = aggregate_cell_risk(shares, preds)
        self.assertEqual(res.risk_level, "UNKNOWN")
        self.assertEqual(res.qualifying_cell_count, 0)
