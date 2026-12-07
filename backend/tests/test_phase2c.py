"""Phase 2C unit tests: feature engineering, rule-based baseline, UNKNOWN, and CART loader."""

import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

import joblib
import numpy as np
from sklearn.tree import DecisionTreeClassifier

from app.schemas.route import Coordinates, RoutePreferences
from app.services.model_loader import MODEL_FEATURE_NAMES, load_cart_model
from app.services.safety_scorer import (
    SafetyScorer,
    extract_features,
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
    )
    defaults.update(overrides)
    return SpatialAssessment(**defaults)


class TestFeatureEngineeringAndUnknown(unittest.TestCase):
    def test_empty_spatial_data_returns_unknown_and_null_scores(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        assessment = _make_assessment()
        result = scorer.score_route(assessment)

        self.assertEqual(result.risk_level, "UNKNOWN")
        self.assertIsNone(result.safety_score)
        self.assertIsNone(result.risk_score)
        self.assertEqual(result.data_coverage.coverage_status, "NO_DATA")
        self.assertEqual(result.data_coverage_ratio, 0.0)
        self.assertTrue(any("Insufficient safety data" in e for e in result.explanations))

    def test_zero_incidents_without_incident_coverage_never_returns_low_risk(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        # Zero incidents, but has_incident_data=False and no usable zone scores
        assessment = _make_assessment(
            incident_count=0,
            has_incident_data=False,
            intersecting_safety_zone_count=1,
            average_safety_zone_score=None,
            has_safety_zone_data=True,
        )
        result = scorer.score_route(assessment)
        self.assertEqual(result.risk_level, "UNKNOWN")
        self.assertIsNone(result.safety_score)

    def test_zero_incidents_with_known_coverage_distinguished_from_missing_data(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        assessment = _make_assessment(
            incident_count=0,
            has_incident_data=True,
        )
        result = scorer.score_route(assessment)
        self.assertEqual(result.risk_level, "LOW_RISK")
        self.assertIsNotNone(result.safety_score)
        self.assertEqual(result.data_coverage.coverage_status, "PARTIAL")
        self.assertTrue(any("No active incident reports" in e for e in result.explanations))

    def test_missing_lighting_stays_null_and_nan_in_features(self) -> None:
        assessment = _make_assessment(has_incident_data=True)
        features = extract_features(assessment)
        self.assertIsNone(features.well_lit_segments_ratio)
        arr = features.to_model_array()
        self.assertEqual(arr.shape, (1, len(MODEL_FEATURE_NAMES)))
        self.assertTrue(np.isnan(arr[0, MODEL_FEATURE_NAMES.index("well_lit_segments_ratio")]))
        self.assertTrue(np.isnan(arr[0, MODEL_FEATURE_NAMES.index("average_incident_severity")]))
        self.assertTrue(np.isnan(arr[0, MODEL_FEATURE_NAMES.index("average_safety_zone_score")]))


class TestRuleBasedBaseline(unittest.TestCase):
    def test_verified_and_unverified_incidents_weighted_separately(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        ts = datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc)

        verified_only = scorer.score_route(
            _make_assessment(
                incident_count=2,
                verified_incident_count=2,
                unverified_incident_count=0,
                average_incident_severity=3.0,
                latest_incident_at=ts,
                has_incident_data=True,
            )
        )
        unverified_only = scorer.score_route(
            _make_assessment(
                incident_count=2,
                verified_incident_count=0,
                unverified_incident_count=2,
                average_incident_severity=3.0,
                latest_incident_at=ts,
                has_incident_data=True,
            )
        )
        self.assertGreater(verified_only.risk_score, unverified_only.risk_score)
        self.assertLess(verified_only.safety_score, unverified_only.safety_score)
        self.assertTrue(any("verified incident report" in e for e in verified_only.explanations))
        self.assertTrue(any("unverified community report" in e for e in unverified_only.explanations))

    def test_null_safety_zone_scores_handled_safely(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        result = scorer.score_route(
            _make_assessment(
                incident_count=1,
                verified_incident_count=1,
                average_incident_severity=2.0,
                has_incident_data=True,
                intersecting_safety_zone_count=2,
                average_safety_zone_score=None,
                safety_zone_coverage_ratio=0.5,
                has_safety_zone_data=True,
            )
        )
        self.assertIsNotNone(result.safety_score)
        self.assertTrue(any("no numeric zone safety scores" in e for e in result.explanations))

    def test_score_bounds_and_risk_threshold_consistency(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        extreme = scorer.score_route(
            _make_assessment(
                incident_count=50,
                verified_incident_count=40,
                unverified_incident_count=10,
                average_incident_severity=5.0,
                has_incident_data=True,
            ),
            preferences=RoutePreferences(avoid_high_incident_zones=True),
        )
        self.assertGreaterEqual(extreme.risk_score, 0.0)
        self.assertLessEqual(extreme.risk_score, 100.0)
        self.assertGreaterEqual(extreme.safety_score, 0.0)
        self.assertLessEqual(extreme.safety_score, 100.0)
        self.assertEqual(extreme.risk_level, "HIGH_RISK")

        self.assertEqual(map_risk_score_to_level(10.0), "LOW_RISK")
        self.assertEqual(map_risk_score_to_level(25.0), "MODERATE_RISK")
        self.assertEqual(map_risk_score_to_level(50.0), "HIGH_RISK")
        self.assertEqual(map_risk_score_to_level(75.0), "HIGH_RISK")


class TestCARTModelLoaderAndInference(unittest.TestCase):
    def test_missing_model_file_falls_back_to_baseline(self) -> None:
        load_res = load_cart_model("nonexistent_dir/missing_model.joblib")
        self.assertEqual(load_res.status, "missing")
        self.assertIsNone(load_res.model)

        scorer = SafetyScorer(model_path="nonexistent_dir/missing_model.joblib", enable_ml=True)
        result = scorer.score_route(_make_assessment(incident_count=1, verified_incident_count=1, has_incident_data=True))
        self.assertEqual(result.scoring_mode, "RULE_BASED")

    def test_invalid_model_artifact_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            bad_path = Path(tmpdir) / "invalid.joblib"
            joblib.dump({"not_a_model": 123}, bad_path)
            res = load_cart_model(str(bad_path))
            self.assertEqual(res.status, "invalid_artifact")
            self.assertIsNone(res.model)

    def test_incompatible_feature_schema_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "wrong_features.joblib"
            clf = DecisionTreeClassifier(random_state=0)
            # Fit with only 3 features instead of 8
            clf.fit([[0, 0, 0], [5, 5, 0]], ["LOW_RISK", "HIGH_RISK"])
            joblib.dump(
                {
                    "model": clf,
                    "feature_names": ["f1", "f2", "f3"],
                    "class_labels": [str(c) for c in clf.classes_],
                    "model_version": "0.1.0",
                    "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                    "data_period": "2026-01_to_2026-10",
                    "data_source": "unit-test",
                    "is_synthetic": True,
                },
                model_path,
            )

            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                res = load_cart_model(str(model_path))
            self.assertEqual(res.status, "incompatible_schema")
            self.assertIsNone(res.model)

    def test_valid_cart_model_inference_and_feature_order(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "valid_cart.joblib"
            clf = DecisionTreeClassifier(random_state=0)
            # Synthetic unit-test fixture ONLY to verify sklearn inference mechanics
            x_fixture = np.array(
                [
                    [0, 0, 0, np.nan, 1, 0.9, 0.8, np.nan],
                    [5, 4, 1, 4.5, 0, np.nan, 0.0, np.nan],
                ],
                dtype=np.float64,
            )
            y_fixture = np.array(["LOW_RISK", "HIGH_RISK"])
            clf.fit(x_fixture, y_fixture)
            joblib.dump(
                {
                    "model": clf,
                    "feature_names": list(MODEL_FEATURE_NAMES),
                    "class_labels": [str(c) for c in clf.classes_],
                    "model_version": "cart-test-v1",
                    "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                    "data_period": "2026-01_to_2026-10",
                    "data_source": "unit-test",
                    "is_synthetic": True,
                },
                model_path,
            )

            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                scorer = SafetyScorer(model_path=str(model_path), enable_ml=True)
                self.assertIsNotNone(scorer.loaded_model)

                result = scorer.score_route(
                    _make_assessment(
                        incident_count=5,
                        verified_incident_count=4,
                        unverified_incident_count=1,
                        average_incident_severity=4.5,
                        has_incident_data=True,
                    ),
                    route_coordinates=[
                        Coordinates(latitude=11.0, longitude=76.95),
                        Coordinates(latitude=11.02, longitude=76.97),
                    ],
                )
            self.assertEqual(result.scoring_mode, "ML")
            self.assertEqual(result.model_version, "cart-test-v1")
            self.assertEqual(result.risk_level, "HIGH_RISK")
            # Uncalibrated ML probabilities must NOT produce fake 0-100 scores
            self.assertIsNone(result.risk_score)
            self.assertIsNone(result.safety_score)

    def test_ml_inference_failure_falls_back_safely_without_fabricating_ml(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        broken_model = MagicMock(spec=DecisionTreeClassifier)
        broken_model.predict.side_effect = RuntimeError("Inference exploded")

        scorer._model_result = MagicMock(
            model=broken_model,
            metadata=MagicMock(training_region_bbox=(10.9, 76.8, 11.1, 77.1), model_version="test"),
        )
        result = scorer.score_route(
            _make_assessment(incident_count=2, verified_incident_count=2, has_incident_data=True),
            route_coordinates=[
                Coordinates(latitude=11.0, longitude=76.95),
                Coordinates(latitude=11.02, longitude=76.97),
            ],
        )
        self.assertEqual(result.scoring_mode, "RULE_BASED")
        self.assertIsNotNone(result.safety_score)


if __name__ == "__main__":
    unittest.main()
