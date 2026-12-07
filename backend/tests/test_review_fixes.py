"""Regression tests for Backend Review Fixes (Issues 1-5, Part 2, and Part 3)."""

import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
import joblib
import numpy as np
from pydantic import ValidationError
from sklearn.tree import DecisionTreeClassifier
from sqlalchemy.dialects import postgresql

from app.routes.routes import classify_and_rank_routes, get_safety_scorer
from app.schemas.route import Coordinates, RouteEvaluateRequest, RoutePreferences
from app.services.model_loader import (
    MODEL_FEATURE_NAMES,
    REPO_ROOT,
    load_cart_model,
    resolve_model_path,
)
from app.services.osrm_service import (
    OSRMRoute,
    OSRMService,
    OSRMUnsupportedModeError,
)
from app.services.safety_scorer import SafetyScorer, get_time_band
from app.services.spatial_service import SpatialAssessment, SpatialService


def _make_osrm_route(idx: int, distance_m: float, duration_s: float) -> OSRMRoute:
    return OSRMRoute(
        distance_meters=distance_m,
        duration_seconds=duration_s,
        polyline="_p~iF~ps|U_ulLnnqC",
        coordinates=[
            Coordinates(latitude=11.0168, longitude=76.9558),
            Coordinates(latitude=11.0200, longitude=76.9600),
        ],
    )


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


class TestIssue1LocalIncidentCoverage(unittest.TestCase):
    def setUp(self) -> None:
        self.chennai_route = [
            Coordinates(latitude=13.0827, longitude=80.2707),
            Coordinates(latitude=13.0900, longitude=80.2800),
        ]

    def test_zero_nearby_incidents_sets_has_incident_data_false_without_global_query(self) -> None:
        mock_db = MagicMock()
        mock_db.execute.return_value.one.return_value = SimpleNamespace(
            incident_count=0,
            verified_count=0,
            unverified_count=0,
            recent_reports_30d=0,
            avg_severity=None,
            latest_reported_at=None,
        )

        service = SpatialService(mock_db)
        result = service.get_nearby_incidents(self.chennai_route)

        # No global count query should be executed
        mock_db.scalar.assert_not_called()
        self.assertEqual(result.incident_count, 0)
        self.assertFalse(result.has_incident_data)

        scorer = SafetyScorer(enable_ml=False)
        eval_res = scorer.score_route(
            _make_assessment(incident_count=0, has_incident_data=result.has_incident_data)
        )
        self.assertEqual(eval_res.risk_level, "UNKNOWN")
        self.assertIsNone(eval_res.safety_score)
        self.assertIsNone(eval_res.risk_score)

    def test_nearby_incidents_keep_verified_and_unverified_separate_and_note_limited_monitoring(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        eval_res = scorer.score_route(
            _make_assessment(
                incident_count=3,
                verified_incident_count=2,
                unverified_incident_count=1,
                average_incident_severity=3.0,
                has_incident_data=True,
                recent_reports_30d=2,
            )
        )
        self.assertNotEqual(eval_res.risk_level, "UNKNOWN")
        self.assertEqual(eval_res.safety_factors.verified_incident_count, 2)
        self.assertEqual(eval_res.safety_factors.unverified_incident_count, 1)
        self.assertNotEqual(eval_res.data_coverage.coverage_status, "FULL")
        self.assertTrue(
            any("do not imply comprehensive monitoring" in e for e in eval_res.explanations)
        )


class TestIssue2RecentIncidents30d(unittest.TestCase):
    def setUp(self) -> None:
        self.coords = [
            Coordinates(latitude=11.0168, longitude=76.9558),
            Coordinates(latitude=11.0250, longitude=76.9650),
        ]

    def test_sql_filters_30d_by_reported_at_with_null_guard(self) -> None:
        mock_db = MagicMock()
        mock_db.execute.return_value.one.return_value = SimpleNamespace(
            incident_count=4,
            verified_count=2,
            unverified_count=2,
            recent_reports_30d=1,
            avg_severity=3.0,
            latest_reported_at=datetime.now(timezone.utc),
        )
        service = SpatialService(mock_db)
        res = service.get_nearby_incidents(self.coords)
        self.assertEqual(res.recent_reports_30d, 1)

        compiled_sql = str(
            mock_db.execute.call_args[0][0].compile(
                dialect=postgresql.dialect(),
                compile_kwargs={"literal_binds": False},
            )
        )
        self.assertIn("reported_at IS NOT NULL", compiled_sql)
        self.assertIn("reported_at >=", compiled_sql)

    def test_recent_incidents_30d_is_none_while_recent_reports_30d_tracks_submissions(self) -> None:
        scorer = SafetyScorer(enable_ml=False)
        eval_res = scorer.score_route(
            _make_assessment(
                incident_count=10,
                verified_incident_count=5,
                unverified_incident_count=5,
                average_incident_severity=3.0,
                has_incident_data=True,
                recent_reports_30d=2,
            )
        )
        self.assertIsNone(eval_res.safety_factors.recent_incidents_30d)
        self.assertEqual(eval_res.safety_factors.recent_reports_30d, 2)
        self.assertNotEqual(
            eval_res.safety_factors.recent_incidents_30d,
            eval_res.safety_factors.incident_count,
        )


class TestIssue3OSRMDrivingDefaultAndUnsupportedModes(unittest.TestCase):
    def setUp(self) -> None:
        self.origin = Coordinates(latitude=11.0168, longitude=76.9558)
        self.destination = Coordinates(latitude=11.0250, longitude=76.9650)

    def test_default_supported_modes_is_driving_only(self) -> None:
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("OSRM_SUPPORTED_MODES", None)
            service = OSRMService(base_url="https://mock-osrm.local")
            self.assertEqual(service.supported_modes, {"driving"})
            service.close()

    def test_driving_works_while_walking_and_cycling_are_rejected_without_fallback(self) -> None:
        requested_urls = []

        def handler(request: httpx.Request) -> httpx.Response:
            requested_urls.append(str(request.url))
            return httpx.Response(
                200,
                json={
                    "code": "Ok",
                    "routes": [
                        {
                            "distance": 1200.0,
                            "duration": 300.0,
                            "geometry": "_p~iF~ps|U_ulLnnqC",
                        }
                    ],
                },
            )

        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("OSRM_SUPPORTED_MODES", None)
            client = httpx.Client(
                base_url="https://mock-osrm.local",
                transport=httpx.MockTransport(handler),
            )
            service = OSRMService(base_url="https://mock-osrm.local", client=client)

            # Driving succeeds
            routes = service.get_routes(self.origin, self.destination, travel_mode="driving")
            self.assertEqual(len(routes), 1)
            self.assertIn("/route/v1/driving/", requested_urls[0])

            # Walking and cycling are rejected before hitting OSRM
            count_before = len(requested_urls)
            with self.assertRaises(OSRMUnsupportedModeError):
                service.get_routes(self.origin, self.destination, travel_mode="walking")
            with self.assertRaises(OSRMUnsupportedModeError):
                service.get_routes(self.origin, self.destination, travel_mode="cycling")  # type: ignore[arg-type]
            self.assertEqual(len(requested_urls), count_before)

    def test_request_schema_rejects_cycling(self) -> None:
        with self.assertRaises(ValidationError):
            RouteEvaluateRequest(
                origin=self.origin,
                destination=self.destination,
                travel_mode="cycling",  # type: ignore[arg-type]
            )

    def test_invalid_configured_mode_rejected(self) -> None:
        with patch.dict(os.environ, {"OSRM_SUPPORTED_MODES": "driving,teleport"}):
            with self.assertRaises(OSRMUnsupportedModeError):
                OSRMService(base_url="https://mock-osrm.local")

    def test_walking_blocked_on_public_osrm_even_if_configured(self) -> None:
        with patch.dict(
            os.environ,
            {
                "OSRM_BASE_URL": "http://router.project-osrm.org",
                "OSRM_SUPPORTED_MODES": "walking,driving",
            },
        ):
            service = OSRMService()
            self.assertEqual(service.supported_modes, {"driving"})
            with self.assertRaises(OSRMUnsupportedModeError):
                service.get_routes(self.origin, self.destination, travel_mode="walking")
            service.close()

    def test_walking_allowed_only_with_custom_non_public_osrm_server(self) -> None:
        requested_urls = []

        def handler(request: httpx.Request) -> httpx.Response:
            requested_urls.append(str(request.url))
            return httpx.Response(
                200,
                json={
                    "code": "Ok",
                    "routes": [
                        {
                            "distance": 800.0,
                            "duration": 600.0,
                            "geometry": "_p~iF~ps|U_ulLnnqC",
                        }
                    ],
                },
            )

        with patch.dict(
            os.environ,
            {
                "OSRM_BASE_URL": "http://localhost:5001",
                "OSRM_SUPPORTED_MODES": "walking,driving",
            },
        ):
            client = httpx.Client(
                base_url="http://localhost:5001",
                transport=httpx.MockTransport(handler),
            )
            service = OSRMService(client=client)
            routes = service.get_routes(self.origin, self.destination, travel_mode="walking")
            self.assertEqual(len(routes), 1)
            self.assertIn("/route/v1/foot/", requested_urls[0])


class TestIssue4RouteLabeling(unittest.TestCase):
    def _eval(self, safety_score, risk_level) -> object:
        scorer = SafetyScorer(enable_ml=False)
        res = scorer.score_route(
            _make_assessment(
                incident_count=1 if risk_level != "UNKNOWN" else 0,
                has_incident_data=(risk_level != "UNKNOWN"),
            )
        )
        return res.__class__(
            safety_score=safety_score,
            risk_score=(100.0 - safety_score) if safety_score is not None else None,
            risk_level=risk_level,
            scoring_mode="RULE_BASED",
            data_coverage_ratio=res.data_coverage_ratio,
            data_coverage_note=res.data_coverage_note,
            safety_factors=res.safety_factors,
            data_coverage=res.data_coverage,
            explanations=res.explanations,
        )

    def test_equal_safety_scores_do_not_invent_safest_and_preserve_fastest(self) -> None:
        routes = [_make_osrm_route(0, 1000, 300), _make_osrm_route(1, 1400, 450)]
        evals = [self._eval(80.0, "LOW_RISK"), self._eval(80.0, "LOW_RISK")]
        ranked = classify_and_rank_routes(routes, evals)  # type: ignore[arg-type]

        types = [r.type for r in ranked]
        self.assertNotIn("SAFEST", types)
        self.assertIn("FASTEST", types)
        self.assertEqual(ranked[0].tags, ["FASTEST"])
        self.assertEqual(ranked[1].tags, ["ALTERNATIVE"])

    def test_small_score_diff_same_risk_level_does_not_invent_safest(self) -> None:
        routes = [_make_osrm_route(0, 1000, 300), _make_osrm_route(1, 1400, 450)]
        evals = [self._eval(82.0, "LOW_RISK"), self._eval(80.0, "LOW_RISK")]
        ranked = classify_and_rank_routes(routes, evals)  # type: ignore[arg-type]

        self.assertTrue(all("LOWEST_ESTIMATED_RISK" not in r.tags for r in ranked))

    def test_meaningful_difference_assigns_safest_and_preserves_fastest_separately(self) -> None:
        routes = [_make_osrm_route(0, 1000, 300), _make_osrm_route(1, 1400, 450)]
        evals = [self._eval(55.0, "MODERATE_RISK"), self._eval(85.0, "LOW_RISK")]
        ranked = classify_and_rank_routes(routes, evals)  # type: ignore[arg-type]

        self.assertEqual(ranked[0].route_id, "osrm_route_1")
        self.assertEqual(ranked[0].type, "SAFEST")
        self.assertEqual(ranked[0].tags, ["LOWEST_ESTIMATED_RISK"])
        self.assertEqual(ranked[1].route_id, "osrm_route_0")
        self.assertEqual(ranked[1].type, "FASTEST")
        self.assertEqual(ranked[1].tags, ["FASTEST"])

    def test_single_route_qualifying_for_both_labels_gets_both_tags(self) -> None:
        routes = [_make_osrm_route(0, 1000, 300), _make_osrm_route(1, 1400, 450)]
        evals = [self._eval(90.0, "LOW_RISK"), self._eval(60.0, "MODERATE_RISK")]
        ranked = classify_and_rank_routes(routes, evals)  # type: ignore[arg-type]

        self.assertEqual(ranked[0].route_id, "osrm_route_0")
        self.assertEqual(ranked[0].type, "SAFEST")
        self.assertEqual(ranked[0].tags, ["LOWEST_ESTIMATED_RISK", "FASTEST"])

    def test_all_unknown_routes_never_invent_safest(self) -> None:
        routes = [_make_osrm_route(0, 1000, 300), _make_osrm_route(1, 1400, 450)]
        evals = [self._eval(None, "UNKNOWN"), self._eval(None, "UNKNOWN")]
        ranked = classify_and_rank_routes(routes, evals)  # type: ignore[arg-type]

        self.assertNotIn("SAFEST", [r.type for r in ranked])
        self.assertEqual(ranked[0].tags, ["FASTEST"])
        self.assertEqual(ranked[1].tags, ["ALTERNATIVE"])


class TestIssue5AndPart3ModelLoaderContract(unittest.TestCase):
    def test_default_model_path_resolves_relative_to_repo_root(self) -> None:
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("ML_MODEL_PATH", None)
            resolved = resolve_model_path()
            self.assertEqual(resolved, REPO_ROOT / "ml/models/safety_model.joblib")
            self.assertNotIn("backend\\ml", str(resolved))

    def test_custom_configured_path(self) -> None:
        with patch.dict(os.environ, {"ML_MODEL_PATH": "custom/dir/model.joblib"}):
            resolved = resolve_model_path()
            self.assertEqual(resolved, REPO_ROOT / "custom/dir/model.joblib")

    def test_synthetic_model_rejected_outside_test_environment(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "synthetic.joblib"
            clf = DecisionTreeClassifier(random_state=0)
            x = np.array(
                [
                    [0, 0, 0, np.nan, 1, 0.9, 0.8, np.nan],
                    [5, 4, 1, 4.5, 0, np.nan, 0.0, np.nan],
                ],
                dtype=np.float64,
            )
            clf.fit(x, np.array(["LOW_RISK", "HIGH_RISK"]))
            joblib.dump(
                {
                    "model": clf,
                    "feature_names": list(MODEL_FEATURE_NAMES),
                    "class_labels": [str(c) for c in clf.classes_],
                    "model_version": "0.1.0",
                    "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                    "data_period": "2026-01_to_2026-10",
                    "data_source": "synthetic",
                    "is_synthetic": True,
                },
                model_path,
            )

            with patch.dict(os.environ, {"ENVIRONMENT": "production"}):
                res = load_cart_model(str(model_path))
                self.assertEqual(res.status, "rejected_synthetic")
                self.assertIsNone(res.model)

    def test_integer_class_labels_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "int_classes.joblib"
            clf = DecisionTreeClassifier(random_state=0)
            x = np.array(
                [
                    [0, 0, 0, np.nan, 1, 0.9, 0.8, np.nan],
                    [5, 4, 1, 4.5, 0, np.nan, 0.0, np.nan],
                ],
                dtype=np.float64,
            )
            clf.fit(x, np.array([0, 3]))
            joblib.dump(
                {
                    "model": clf,
                    "feature_names": list(MODEL_FEATURE_NAMES),
                    "class_labels": [str(c) for c in clf.classes_],
                    "model_version": "0.1.0",
                    "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                    "data_period": "2026-01_to_2026-10",
                    "data_source": "unit-test",
                    "is_synthetic": False,
                },
                model_path,
            )
            res = load_cart_model(str(model_path))
            self.assertEqual(res.status, "invalid_artifact")
            self.assertIsNone(res.model)

    def test_cached_safety_scorer_and_time_band(self) -> None:
        get_safety_scorer.cache_clear()
        s1 = get_safety_scorer()
        s2 = get_safety_scorer()
        self.assertIs(s1, s2)
        self.assertEqual(get_time_band(datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc)), "MORNING")
        self.assertEqual(get_time_band(datetime(2026, 12, 1, 23, 0, tzinfo=timezone.utc)), "NIGHT")

    def _fit_valid_clf(self) -> DecisionTreeClassifier:
        clf = DecisionTreeClassifier(random_state=0)
        x = np.array(
            [
                [0, 0, 0, np.nan, 1, 0.9, 0.8, np.nan],
                [5, 4, 1, 4.5, 0, np.nan, 0.0, np.nan],
            ],
            dtype=np.float64,
        )
        clf.fit(x, np.array(["LOW_RISK", "HIGH_RISK"]))
        return clf

    def test_class_label_mismatch_and_duplicates_rejected(self) -> None:
        clf = self._fit_valid_clf()
        # Note: sklearn sorts classes_ alphabetically -> ['HIGH_RISK', 'LOW_RISK']
        with tempfile.TemporaryDirectory() as tmpdir:
            for bad_labels in (
                ["LOW_RISK", "LOW_RISK"],  # duplicates
                ["LOW_RISK", "HIGH_RISK"],  # order mismatch vs classes_
                ["LOW_RISK", "MODERATE_RISK", "HIGH_RISK"],  # extra label
            ):
                model_path = Path(tmpdir) / "bad_labels.joblib"
                joblib.dump(
                    {
                        "model": clf,
                        "feature_names": list(MODEL_FEATURE_NAMES),
                        "class_labels": bad_labels,
                        "model_version": "0.1.0",
                        "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                        "data_period": "2026-01_to_2026-10",
                        "data_source": "unit-test",
                        "is_synthetic": False,
                    },
                    model_path,
                )
                res = load_cart_model(str(model_path))
                self.assertEqual(res.status, "invalid_artifact")
                self.assertIsNone(res.model)

    def test_invalid_bounding_boxes_and_model_format_rejected(self) -> None:
        clf = self._fit_valid_clf()
        classes = [str(c) for c in clf.classes_]
        with tempfile.TemporaryDirectory() as tmpdir:
            for bad_bbox in (
                [11.1, 76.8, 10.9, 77.1],  # inverted min_lat > max_lat
                [10.9, 76.8, 95.0, 77.1],  # out of range lat
                [10.9, 76.8, 10.9, 77.1],  # degenerate zero-height box
                [10.9, float("nan"), 11.1, 77.1],  # non-finite
            ):
                model_path = Path(tmpdir) / "bad_bbox.joblib"
                joblib.dump(
                    {
                        "model": clf,
                        "feature_names": list(MODEL_FEATURE_NAMES),
                        "class_labels": classes,
                        "model_version": "0.1.0",
                        "training_region_bbox": bad_bbox,
                        "data_period": "2026-01_to_2026-10",
                        "data_source": "unit-test",
                        "is_synthetic": False,
                    },
                    model_path,
                )
                res = load_cart_model(str(model_path))
                self.assertEqual(res.status, "invalid_artifact")
                self.assertIsNone(res.model)

            # Wrong model_format (grid-cell vs route-level) must not be silently loaded
            fmt_path = Path(tmpdir) / "grid_format.joblib"
            joblib.dump(
                {
                    "model": clf,
                    "model_format": "grid_cell_time_band_v1",
                    "feature_names": list(MODEL_FEATURE_NAMES),
                    "class_labels": classes,
                    "model_version": "0.1.0",
                    "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                    "data_period": "2026-01_to_2026-10",
                    "data_source": "unit-test",
                    "is_synthetic": False,
                },
                fmt_path,
            )
            res_fmt = load_cart_model(str(fmt_path))
            self.assertEqual(res_fmt.status, "incompatible_schema")
            self.assertIsNone(res_fmt.model)

    def test_route_outside_training_bbox_skips_ml_and_falls_back(self) -> None:
        clf = self._fit_valid_clf()
        classes = [str(c) for c in clf.classes_]
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "coimbatore_only.joblib"
            joblib.dump(
                {
                    "model": clf,
                    "feature_names": list(MODEL_FEATURE_NAMES),
                    "class_labels": classes,
                    "model_version": "coimbatore-v1",
                    "training_region_bbox": [10.9, 76.8, 11.1, 77.1],
                    "data_period": "2026-01_to_2026-10",
                    "data_source": "unit-test",
                    "is_synthetic": False,
                },
                model_path,
            )
            with patch.dict(os.environ, {"ENVIRONMENT": "test"}):
                scorer = SafetyScorer(model_path=str(model_path), enable_ml=True)
                self.assertIsNotNone(scorer.loaded_model)

                # Route in Chennai (outside Coimbatore bbox) with local evidence -> RULE_BASED fallback
                chennai_coords = [
                    Coordinates(latitude=13.0827, longitude=80.2707),
                    Coordinates(latitude=13.0900, longitude=80.2800),
                ]
                res_outside = scorer.score_route(
                    _make_assessment(
                        incident_count=2,
                        verified_incident_count=2,
                        average_incident_severity=3.0,
                        has_incident_data=True,
                    ),
                    route_coordinates=chennai_coords,
                )
                self.assertEqual(res_outside.scoring_mode, "RULE_BASED")
                self.assertIsNone(res_outside.model_version)
                self.assertTrue(
                    any("outside" in e.lower() and "training region" in e.lower() for e in res_outside.explanations)
                )

                # Route in Chennai with NO local evidence -> UNKNOWN
                res_outside_unknown = scorer.score_route(
                    _make_assessment(),
                    route_coordinates=chennai_coords,
                )
                self.assertEqual(res_outside_unknown.risk_level, "UNKNOWN")
                self.assertIsNone(res_outside_unknown.safety_score)

                # Route inside Coimbatore bbox -> ML inference runs
                coimbatore_coords = [
                    Coordinates(latitude=11.0168, longitude=76.9558),
                    Coordinates(latitude=11.0250, longitude=76.9650),
                ]
                res_inside = scorer.score_route(
                    _make_assessment(
                        incident_count=5,
                        verified_incident_count=4,
                        unverified_incident_count=1,
                        average_incident_severity=4.5,
                        has_incident_data=True,
                    ),
                    route_coordinates=coimbatore_coords,
                )
                self.assertEqual(res_inside.scoring_mode, "ML")
                self.assertEqual(res_inside.model_version, "coimbatore-v1")
                self.assertEqual(res_inside.risk_level, "HIGH_RISK")


class TestLivePostGISRegression(unittest.TestCase):
    @unittest.skipUnless(
        os.getenv("RUN_POSTGIS_TESTS") == "1",
        "Set RUN_POSTGIS_TESTS=1 to run live PostgreSQL + PostGIS integration tests.",
    )
    def test_distant_incidents_and_30d_filter_in_postgis(self) -> None:
        from geoalchemy2.elements import WKTElement
        from app.database.session import SessionLocal
        from app.models.spatial import IncidentReport

        now = datetime.now(timezone.utc)
        db = SessionLocal()
        created_ids = []
        try:
            # Gandhipuram (Coimbatore): 11.0168, 76.9558 -> recent (5d) + old (45d)
            inc_recent = IncidentReport(
                location=WKTElement("POINT(76.9558 11.0168)", srid=4326),
                incident_type="test_regression",
                severity=3,
                is_verified=True,
                is_active=True,
                reported_at=now - timedelta(days=5),
            )
            inc_old = IncidentReport(
                location=WKTElement("POINT(76.9559 11.0169)", srid=4326),
                incident_type="test_regression",
                severity=2,
                is_verified=False,
                is_active=True,
                reported_at=now - timedelta(days=45),
            )
            db.add_all([inc_recent, inc_old])
            db.flush()
            created_ids.extend([inc_recent.id, inc_old.id])

            service = SpatialService(db)

            # Route in Chennai (far away) -> 0 nearby, has_incident_data MUST be False
            chennai_route = [
                Coordinates(latitude=13.0827, longitude=80.2707),
                Coordinates(latitude=13.0900, longitude=80.2800),
            ]
            chennai_res = service.get_nearby_incidents(chennai_route)
            self.assertEqual(chennai_res.incident_count, 0)
            self.assertFalse(chennai_res.has_incident_data)

            # Route in Gandhipuram -> 2 nearby (1 verified, 1 unverified), 1 in last 30d
            gandhipuram_route = [
                Coordinates(latitude=11.0160, longitude=76.9550),
                Coordinates(latitude=11.0175, longitude=76.9565),
            ]
            coimbatore_res = service.get_nearby_incidents(gandhipuram_route)
            self.assertGreaterEqual(coimbatore_res.incident_count, 2)
            self.assertGreaterEqual(coimbatore_res.verified_incident_count, 1)
            self.assertGreaterEqual(coimbatore_res.unverified_incident_count, 1)
            self.assertEqual(coimbatore_res.recent_reports_30d, 1)
            self.assertTrue(coimbatore_res.has_incident_data)
        finally:
            if created_ids:
                db.rollback()
            db.close()
