"""Phase 2D unit and TestClient tests for POST /api/v1/routes/evaluate."""

import unittest
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.database.session import get_db
from app.main import app
from app.routes.routes import get_osrm_service, get_safety_scorer
from app.schemas.route import Coordinates
from app.services.osrm_service import (
    OSRMConnectionError,
    OSRMNoRouteError,
    OSRMRoute,
    OSRMTimeoutError,
    OSRMUnsupportedModeError,
)
from app.services.safety_scorer import SafetyScorer
from app.services.spatial_service import SpatialAssessment


def _sample_osrm_routes() -> list[OSRMRoute]:
    return [
        OSRMRoute(
            distance_meters=1400.0,
            duration_seconds=900.0,
            polyline="_p~iF~ps|U_ulLnnqC",
            coordinates=[
                Coordinates(latitude=38.5, longitude=-120.2),
                Coordinates(latitude=40.7, longitude=-120.95),
            ],
        ),
        OSRMRoute(
            distance_meters=1850.0,
            duration_seconds=1200.0,
            polyline="_p~iF~ps|U_ulLnnqC_mqNvxq`@",
            coordinates=[
                Coordinates(latitude=38.5, longitude=-120.2),
                Coordinates(latitude=40.7, longitude=-120.95),
                Coordinates(latitude=43.252, longitude=-126.453),
            ],
        ),
        OSRMRoute(
            distance_meters=2100.0,
            duration_seconds=1350.0,
            polyline="_p~iF~ps|U_ulLnnqC",
            coordinates=[
                Coordinates(latitude=38.5, longitude=-120.2),
                Coordinates(latitude=40.7, longitude=-120.95),
            ],
        ),
    ]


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


class TestRouteEvaluationEndpoint(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)
        self.valid_payload = {
            "origin": {"latitude": 38.5, "longitude": -120.2},
            "destination": {"latitude": 43.252, "longitude": -126.453},
            "travel_mode": "walking",
        }
        self.mock_db = MagicMock()
        self.active_user = SimpleNamespace(
            id="usr_phase2d_test",
            email="phase2d@example.com",
            is_active=True,
        )
        self.valid_token = create_access_token(
            {"sub": self.active_user.id, "email": self.active_user.email}
        )
        self.auth_headers = {"Authorization": f"Bearer {self.valid_token}"}

    def tearDown(self) -> None:
        app.dependency_overrides.clear()

    def _override_auth_db(self) -> None:
        def fake_get_db():
            # Simulate get_current_user lookup returning active user
            self.mock_db.scalar.return_value = self.active_user
            try:
                yield self.mock_db
            finally:
                self.mock_db.close()

        app.dependency_overrides[get_db] = fake_get_db

    def test_openapi_includes_route_evaluate_endpoint(self) -> None:
        resp = self.client.get("/openapi.json")
        self.assertEqual(resp.status_code, 200)
        paths = resp.json().get("paths", {})
        self.assertIn("/api/v1/routes/evaluate", paths)
        self.assertIn("post", paths["/api/v1/routes/evaluate"])

    def test_missing_invalid_and_expired_jwt_rejected_401(self) -> None:
        # Missing header
        resp_missing = self.client.post("/api/v1/routes/evaluate", json=self.valid_payload)
        self.assertEqual(resp_missing.status_code, 401)

        # Invalid token
        resp_bad = self.client.post(
            "/api/v1/routes/evaluate",
            json=self.valid_payload,
            headers={"Authorization": "Bearer not-a-jwt"},
        )
        self.assertEqual(resp_bad.status_code, 401)

        # Expired token
        expired = create_access_token(
            {"sub": self.active_user.id},
            expires_delta=timedelta(minutes=-5),
        )
        resp_exp = self.client.post(
            "/api/v1/routes/evaluate",
            json=self.valid_payload,
            headers={"Authorization": f"Bearer {expired}"},
        )
        self.assertEqual(resp_exp.status_code, 401)

    def test_invalid_coordinates_and_identical_origin_destination_rejected_422(self) -> None:
        self._override_auth_db()

        bad_coords = {
            "origin": {"latitude": 95.0, "longitude": -120.2},
            "destination": {"latitude": 43.252, "longitude": -126.453},
        }
        resp_bad = self.client.post(
            "/api/v1/routes/evaluate", json=bad_coords, headers=self.auth_headers
        )
        self.assertEqual(resp_bad.status_code, 422)

        identical = {
            "origin": {"latitude": 38.5, "longitude": -120.2},
            "destination": {"latitude": 38.5, "longitude": -120.2},
        }
        resp_same = self.client.post(
            "/api/v1/routes/evaluate", json=identical, headers=self.auth_headers
        )
        self.assertEqual(resp_same.status_code, 422)

    def test_osrm_error_mappings(self) -> None:
        self._override_auth_db()

        for exc, expected_status in [
            (OSRMUnsupportedModeError("Unsupported mode"), 422),
            (OSRMNoRouteError("No route"), 404),
            (OSRMTimeoutError("Timeout"), 504),
            (OSRMConnectionError("Conn failed"), 503),
        ]:
            mock_osrm = MagicMock()
            mock_osrm.get_routes.side_effect = exc
            app.dependency_overrides[get_osrm_service] = (lambda svc: (lambda: svc))(mock_osrm)

            resp = self.client.post(
                "/api/v1/routes/evaluate",
                json=self.valid_payload,
                headers=self.auth_headers,
            )
            self.assertEqual(resp.status_code, expected_status)
            mock_osrm.close.assert_called_once()

    @patch("app.routes.routes.SpatialService")
    def test_successful_evaluation_with_known_scores_classifies_safest_fastest_alternative(
        self, mock_spatial_cls: MagicMock
    ) -> None:
        self._override_auth_db()
        mock_osrm = MagicMock()
        mock_osrm.get_routes.return_value = _sample_osrm_routes()
        app.dependency_overrides[get_osrm_service] = lambda: mock_osrm
        app.dependency_overrides[get_safety_scorer] = lambda: SafetyScorer(enable_ml=False)

        # Route 0 (fastest, 900s): 3 verified incidents -> higher risk
        # Route 1 (1200s): 0 incidents with data available -> SAFEST
        # Route 2 (1350s): 1 verified incident -> ALTERNATIVE
        mock_spatial_instance = mock_spatial_cls.return_value
        mock_spatial_instance.assess_route.side_effect = [
            _make_assessment(
                incident_count=3,
                verified_incident_count=3,
                average_incident_severity=4.0,
                has_incident_data=True,
            ),
            _make_assessment(incident_count=0, has_incident_data=True),
            _make_assessment(
                incident_count=1,
                verified_incident_count=1,
                average_incident_severity=2.0,
                has_incident_data=True,
            ),
        ]

        resp = self.client.post(
            "/api/v1/routes/evaluate",
            json=self.valid_payload,
            headers=self.auth_headers,
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()

        self.assertIn("disclaimer", body)
        self.assertIn("evaluated_at", body)
        routes = body["routes"]
        self.assertEqual(len(routes), 3)

        # Ranked highest safety_score first -> Route 1 (SAFEST)
        self.assertEqual(routes[0]["type"], "SAFEST")
        self.assertEqual(routes[0]["route_id"], "osrm_route_1")
        self.assertEqual(routes[1]["type"], "ALTERNATIVE")
        self.assertEqual(routes[2]["type"], "FASTEST")
        self.assertEqual(routes[2]["route_id"], "osrm_route_0")

        # Verify response contract & no fabricated lighting
        for r in routes:
            self.assertIsNone(r["safety_factors"]["well_lit_segments_ratio"])
            self.assertIn("incident_count", r["safety_factors"])
            self.assertIn("verified_incident_count", r["safety_factors"])
            self.assertIn("unverified_incident_count", r["safety_factors"])
            self.assertIn("coverage_status", r["data_coverage"])
            self.assertTrue(len(r["coordinates"]) >= 2)
            self.assertTrue(len(r["explanations"]) >= 1)

        self.assertEqual(mock_spatial_instance.assess_route.call_count, 3)
        self.mock_db.close.assert_called_once()

    @patch("app.routes.routes.SpatialService")
    def test_all_unknown_candidates_never_invent_safest_or_scores(
        self, mock_spatial_cls: MagicMock
    ) -> None:
        self._override_auth_db()
        mock_osrm = MagicMock()
        mock_osrm.get_routes.return_value = _sample_osrm_routes()
        app.dependency_overrides[get_osrm_service] = lambda: mock_osrm
        app.dependency_overrides[get_safety_scorer] = lambda: SafetyScorer(enable_ml=False)

        mock_spatial_cls.return_value.assess_route.return_value = _make_assessment()

        resp = self.client.post(
            "/api/v1/routes/evaluate",
            json=self.valid_payload,
            headers=self.auth_headers,
        )
        self.assertEqual(resp.status_code, 200)
        routes = resp.json()["routes"]
        self.assertEqual(len(routes), 3)

        route_types = [r["type"] for r in routes]
        self.assertNotIn("SAFEST", route_types)
        self.assertEqual(route_types[0], "FASTEST")
        self.assertEqual(route_types[1:], ["ALTERNATIVE", "ALTERNATIVE"])

        for r in routes:
            self.assertEqual(r["risk_level"], "UNKNOWN")
            self.assertIsNone(r["safety_score"])
            self.assertIsNone(r["risk_score"])
            self.assertIsNone(r["safety_factors"]["well_lit_segments_ratio"])
            self.assertEqual(r["data_coverage"]["coverage_status"], "NO_DATA")
            self.assertTrue(any("Insufficient safety data" in e for e in r["explanations"]))

    @patch("app.routes.routes.SpatialService")
    def test_spatial_error_closes_db_and_hides_internals(
        self, mock_spatial_cls: MagicMock
    ) -> None:
        self._override_auth_db()
        mock_osrm = MagicMock()
        mock_osrm.get_routes.return_value = _sample_osrm_routes()[:1]
        app.dependency_overrides[get_osrm_service] = lambda: mock_osrm

        mock_spatial_cls.return_value.assess_route.side_effect = RuntimeError(
            "secret_db_connection_string_leak"
        )

        resp = self.client.post(
            "/api/v1/routes/evaluate",
            json=self.valid_payload,
            headers=self.auth_headers,
        )
        self.assertEqual(resp.status_code, 500)
        self.assertNotIn("secret_db_connection_string_leak", resp.text)
        self.mock_db.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
