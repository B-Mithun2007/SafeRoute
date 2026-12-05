"""Phase 2B unit tests for PostGIS SpatialService (plus opt-in live PostGIS test)."""

import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

from sqlalchemy.dialects import postgresql

from app.schemas.route import Coordinates
from app.services.spatial_service import (
    SpatialService,
    SpatialValidationError,
    build_route_wkt,
)


class TestRouteCoordinateValidationAndWKT(unittest.TestCase):
    def test_wkt_uses_longitude_latitude_xy_order(self) -> None:
        coords = [
            Coordinates(latitude=37.7749, longitude=-122.4194),
            Coordinates(latitude=37.7897, longitude=-122.4014),
        ]
        wkt = build_route_wkt(coords)
        self.assertEqual(wkt, "LINESTRING(-122.4194 37.7749, -122.4014 37.7897)")

    def test_empty_or_single_point_route_rejected(self) -> None:
        with self.assertRaises(SpatialValidationError):
            build_route_wkt([])
        with self.assertRaises(SpatialValidationError):
            build_route_wkt([Coordinates(latitude=37.7749, longitude=-122.4194)])

    def test_invalid_coordinate_bounds_rejected(self) -> None:
        bad_lat = SimpleNamespace(latitude=95.0, longitude=-122.0)
        valid = Coordinates(latitude=37.7749, longitude=-122.4194)
        with self.assertRaises(SpatialValidationError):
            build_route_wkt([bad_lat, valid])

        bad_lon = SimpleNamespace(latitude=37.7, longitude=185.0)
        with self.assertRaises(SpatialValidationError):
            build_route_wkt([valid, bad_lon])


class TestSpatialServiceMockedQueries(unittest.TestCase):
    def setUp(self) -> None:
        self.coords = [
            Coordinates(latitude=37.7749, longitude=-122.4194),
            Coordinates(latitude=37.7897, longitude=-122.4014),
        ]

    def test_incident_query_uses_100m_geography_and_active_filter(self) -> None:
        mock_db = MagicMock()
        mock_db.scalar.return_value = 4
        latest_ts = datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc)
        mock_db.execute.return_value.one.return_value = SimpleNamespace(
            incident_count=3,
            verified_count=2,
            unverified_count=1,
            avg_severity=3.5,
            latest_reported_at=latest_ts,
        )

        service = SpatialService(mock_db)
        result = service.get_nearby_incidents(self.coords)

        self.assertEqual(result.incident_count, 3)
        self.assertEqual(result.verified_incident_count, 2)
        self.assertEqual(result.unverified_incident_count, 1)
        self.assertEqual(result.average_incident_severity, 3.5)
        self.assertEqual(result.latest_incident_at, latest_ts)
        self.assertTrue(result.has_incident_data)

        compiled_sql = str(
            mock_db.execute.call_args[0][0].compile(
                dialect=postgresql.dialect(),
                compile_kwargs={"literal_binds": True},
            )
        )
        self.assertIn("ST_DWithin", compiled_sql)
        self.assertIn("geography", compiled_sql.lower())
        self.assertIn("100.0", compiled_sql)
        self.assertIn("incident_reports.is_active IS true", compiled_sql)
        self.assertIn("incident_reports.is_verified IS true", compiled_sql)
        self.assertIn("incident_reports.is_verified IS false", compiled_sql)

    def test_empty_incident_table_returns_zero_and_nulls(self) -> None:
        mock_db = MagicMock()
        mock_db.scalar.return_value = 0
        mock_db.execute.return_value.one.return_value = SimpleNamespace(
            incident_count=0,
            verified_count=0,
            unverified_count=0,
            avg_severity=None,
            latest_reported_at=None,
        )

        service = SpatialService(mock_db)
        result = service.get_nearby_incidents(self.coords)

        self.assertEqual(result.incident_count, 0)
        self.assertEqual(result.verified_incident_count, 0)
        self.assertEqual(result.unverified_incident_count, 0)
        self.assertIsNone(result.average_incident_severity)
        self.assertIsNone(result.latest_incident_at)
        self.assertFalse(result.has_incident_data)

    def test_safety_zone_intersection_uses_st_union_and_handles_null_scores(self) -> None:
        mock_db = MagicMock()
        mock_db.scalar.return_value = 2
        mock_db.execute.return_value.one.return_value = SimpleNamespace(
            zone_count=2,
            avg_score=None,
            total_length_m=1000.0,
            covered_length_m=450.0,
        )

        service = SpatialService(mock_db)
        result = service.get_safety_zone_metrics(self.coords)

        self.assertEqual(result.intersecting_safety_zone_count, 2)
        self.assertIsNone(result.average_safety_zone_score)
        self.assertAlmostEqual(result.safety_zone_coverage_ratio, 0.45)
        self.assertTrue(result.has_safety_zone_data)

        compiled_sql = str(
            mock_db.execute.call_args[0][0].compile(
                dialect=postgresql.dialect(),
                compile_kwargs={"literal_binds": True},
            )
        )
        self.assertIn("ST_Intersects", compiled_sql)
        self.assertIn("ST_Union", compiled_sql)
        self.assertIn("ST_Intersection", compiled_sql)
        self.assertIn("ST_Length", compiled_sql)
        self.assertIn("geography", compiled_sql.lower())
        self.assertIn("safety_zones.boundary IS NOT NULL", compiled_sql)

    def test_coverage_ratio_is_clamped_to_0_and_1(self) -> None:
        mock_db = MagicMock()
        mock_db.scalar.return_value = 1
        # Simulate slight floating-point overshoot from PostGIS
        mock_db.execute.return_value.one.return_value = SimpleNamespace(
            zone_count=1,
            avg_score=0.82,
            total_length_m=500.0,
            covered_length_m=500.0001,
        )

        service = SpatialService(mock_db)
        result = service.get_safety_zone_metrics(self.coords)
        self.assertEqual(result.safety_zone_coverage_ratio, 1.0)
        self.assertGreaterEqual(result.safety_zone_coverage_ratio, 0.0)
        self.assertLessEqual(result.safety_zone_coverage_ratio, 1.0)

    def test_assess_route_preserves_missing_data_and_never_invents_lighting(self) -> None:
        mock_db = MagicMock()
        mock_db.scalar.side_effect = [0, 0]
        mock_db.execute.return_value.one.side_effect = [
            SimpleNamespace(
                incident_count=0,
                verified_count=0,
                unverified_count=0,
                avg_severity=None,
                latest_reported_at=None,
            ),
            SimpleNamespace(
                zone_count=0,
                avg_score=None,
                total_length_m=1000.0,
                covered_length_m=0.0,
            ),
        ]

        service = SpatialService(mock_db)
        assessment = service.assess_route(self.coords)

        self.assertFalse(assessment.has_incident_data)
        self.assertFalse(assessment.has_safety_zone_data)
        self.assertFalse(assessment.has_lighting_data)
        self.assertIsNone(assessment.well_lit_segments_ratio)
        self.assertEqual(assessment.safety_zone_coverage_ratio, 0.0)
        self.assertFalse(hasattr(assessment, "risk_level"))
        self.assertFalse(hasattr(assessment, "safety_score"))


@unittest.skipUnless(
    os.getenv("RUN_POSTGIS_TESTS") == "1",
    "Opt-in live PostGIS test. Set RUN_POSTGIS_TESTS=1 to run against PostgreSQL + PostGIS.",
)
class TestSpatialServiceLivePostGIS(unittest.TestCase):
    """Opt-in integration test using rolled-back transaction against PostgreSQL + PostGIS."""

    def test_overlapping_polygons_not_double_counted_in_postgis(self) -> None:
        from geoalchemy2.elements import WKTElement
        from sqlalchemy.orm import Session

        from app.database.session import engine
        from app.models.spatial import IncidentReport, SafetyZone

        coords = [
            Coordinates(latitude=0.0, longitude=0.0),
            Coordinates(latitude=0.0, longitude=0.01),
        ]

        with engine.connect() as conn:
            tx = conn.begin()
            try:
                session = Session(bind=conn)
                # Two overlapping zones covering the same first half (0.0 -> 0.005)
                zone_a = SafetyZone(
                    name="Test Zone A",
                    boundary=WKTElement(
                        "POLYGON((0.0 -0.001, 0.005 -0.001, 0.005 0.001, 0.0 0.001, 0.0 -0.001))",
                        srid=4326,
                    ),
                    safety_score=0.8,
                    is_active=True,
                )
                zone_b = SafetyZone(
                    name="Test Zone B",
                    boundary=WKTElement(
                        "POLYGON((0.0 -0.001, 0.005 -0.001, 0.005 0.001, 0.0 0.001, 0.0 -0.001))",
                        srid=4326,
                    ),
                    safety_score=None,
                    is_active=True,
                )
                inc_near = IncidentReport(
                    location=WKTElement("POINT(0.002 0.0002)", srid=4326),
                    incident_type="test",
                    severity=4,
                    is_verified=True,
                    is_active=True,
                )
                session.add_all([zone_a, zone_b, inc_near])
                session.flush()

                assessment = SpatialService(session).assess_route(coords, radius_meters=100.0)
                self.assertGreaterEqual(assessment.intersecting_safety_zone_count, 2)
                self.assertAlmostEqual(assessment.average_safety_zone_score, 0.8, places=4)
                # Overlapping 50% polygons must still yield ~0.5 coverage, never ~1.0
                self.assertLess(assessment.safety_zone_coverage_ratio, 0.6)
                self.assertGreater(assessment.safety_zone_coverage_ratio, 0.4)
                self.assertGreaterEqual(assessment.incident_count, 1)
                self.assertGreaterEqual(assessment.verified_incident_count, 1)
            finally:
                tx.rollback()


if __name__ == "__main__":
    unittest.main()
