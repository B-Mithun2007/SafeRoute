"""PostGIS Spatial Service for SafeRoute-AI.

Evaluates geographical safety context around a candidate route using
PostgreSQL + PostGIS (SRID 4326) and Geography casts for metre-accurate
distances and lengths.

Data quality principles:
  - Missing or empty spatial data is never treated as proof of safety.
  - Verified and unverified incident reports are kept distinguishable.
  - Street lighting coverage is never invented (remains unavailable / None).
  - Final safety scores and risk labels are NOT computed in this module.
"""

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional, Sequence

from geoalchemy2 import Geography
from sqlalchemy import case, cast, func, select
from sqlalchemy.orm import Session

from app.models.spatial import IncidentReport, SafetyZone
from app.schemas.route import Coordinates

DEFAULT_INCIDENT_RADIUS_METERS = 100.0
SRID_WGS84 = 4326


class SpatialValidationError(ValueError):
    """Raised when route coordinates are empty or invalid."""


@dataclass(frozen=True)
class IncidentProximityResult:
    """Aggregated active incident metrics within a metre radius of a route."""

    incident_count: int
    verified_incident_count: int
    unverified_incident_count: int
    recent_reports_30d: int
    average_incident_severity: Optional[float]
    latest_incident_at: Optional[datetime]
    has_incident_data: bool


@dataclass(frozen=True)
class SafetyZoneMetricsResult:
    """Aggregated active safety-zone metrics intersecting a route."""

    intersecting_safety_zone_count: int
    average_safety_zone_score: Optional[float]
    safety_zone_coverage_ratio: float
    has_safety_zone_data: bool


@dataclass(frozen=True)
class SpatialAssessment:
    """Combined PostGIS spatial context for a candidate route."""

    incident_count: int
    verified_incident_count: int
    unverified_incident_count: int
    average_incident_severity: Optional[float]
    latest_incident_at: Optional[datetime]
    intersecting_safety_zone_count: int
    average_safety_zone_score: Optional[float]
    safety_zone_coverage_ratio: float
    has_incident_data: bool
    has_safety_zone_data: bool
    has_lighting_data: bool = False
    well_lit_segments_ratio: Optional[float] = None
    recent_reports_30d: int = 0
    route_length_meters: float = 0.0


def validate_route_coordinates(route_coordinates: Sequence[Coordinates]) -> None:
    """Validates that route coordinates form a valid non-empty LineString."""
    if not route_coordinates or len(route_coordinates) < 2:
        raise SpatialValidationError(
            "Route must contain at least 2 coordinates to construct a LineString."
        )

    for idx, coord in enumerate(route_coordinates):
        if not math.isfinite(coord.latitude) or not math.isfinite(coord.longitude):
            raise SpatialValidationError(
                f"Coordinate at index {idx} contains non-finite values."
            )
        if coord.latitude < -90.0 or coord.latitude > 90.0:
            raise SpatialValidationError(
                f"Latitude at index {idx} out of bounds [-90, 90]: {coord.latitude}"
            )
        if coord.longitude < -180.0 or coord.longitude > 180.0:
            raise SpatialValidationError(
                f"Longitude at index {idx} out of bounds [-180, 180]: {coord.longitude}"
            )


def build_route_wkt(route_coordinates: Sequence[Coordinates]) -> str:
    """Constructs a PostGIS LineString WKT in X,Y order (longitude, latitude)."""
    validate_route_coordinates(route_coordinates)
    points = ", ".join(f"{c.longitude} {c.latitude}" for c in route_coordinates)
    return f"LINESTRING({points})"


class SpatialService:
    """Reusable PostGIS spatial query service backed by a SQLAlchemy Session."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_nearby_incidents(
        self,
        route_coordinates: Sequence[Coordinates],
        radius_meters: float = DEFAULT_INCIDENT_RADIUS_METERS,
    ) -> IncidentProximityResult:
        """Finds active incidents within ``radius_meters`` of the route using Geography."""
        if radius_meters <= 0 or not math.isfinite(radius_meters):
            raise SpatialValidationError("radius_meters must be a positive finite number.")

        route_wkt = build_route_wkt(route_coordinates)
        route_geom = func.ST_GeomFromText(route_wkt, SRID_WGS84)
        route_geog = cast(route_geom, Geography)
        incident_geog = cast(IncidentReport.location, Geography)

        # Compute 30-day submission cutoff based on reported_at (submission timestamp,
        # NOT incident occurrence time — IncidentReport has no occurred_at column).
        cutoff_30d = datetime.now(timezone.utc) - timedelta(days=30)

        stmt = select(
            func.count(IncidentReport.id).label("incident_count"),
            func.coalesce(
                func.sum(case((IncidentReport.is_verified.is_(True), 1), else_=0)),
                0,
            ).label("verified_count"),
            func.coalesce(
                func.sum(case((IncidentReport.is_verified.is_(False), 1), else_=0)),
                0,
            ).label("unverified_count"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            IncidentReport.reported_at.is_not(None)
                            & (IncidentReport.reported_at >= cutoff_30d),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("recent_reports_30d"),
            func.avg(IncidentReport.severity).label("avg_severity"),
            func.max(IncidentReport.reported_at).label("latest_reported_at"),
        ).where(
            IncidentReport.is_active.is_(True),
            func.ST_DWithin(incident_geog, route_geog, radius_meters),
        )

        row = self.db.execute(stmt).one()
        incident_count = int(row.incident_count or 0)
        verified_count = int(row.verified_count or 0)
        unverified_count = int(row.unverified_count or 0)
        recent_reports_30d = int(getattr(row, "recent_reports_30d", 0) or 0)
        avg_severity = float(row.avg_severity) if row.avg_severity is not None else None

        # Conservative local-only coverage:
        # Never use a global table count (incidents in another city must not mark
        # an unmonitored route as having incident coverage). Without a spatial
        # coverage grid or ward-level reporting metadata table, 0 nearby incidents
        # cannot be distinguished from an unmonitored area, so has_incident_data
        # is True only when local incident reports were actually observed along
        # the route.
        return IncidentProximityResult(
            incident_count=incident_count,
            verified_incident_count=verified_count,
            unverified_incident_count=unverified_count,
            recent_reports_30d=recent_reports_30d,
            average_incident_severity=avg_severity,
            latest_incident_at=row.latest_reported_at,
            has_incident_data=incident_count > 0,
        )

    def get_safety_zone_metrics(
        self,
        route_coordinates: Sequence[Coordinates],
    ) -> SafetyZoneMetricsResult:
        """Finds active safety zones intersecting the route and computes unioned coverage."""
        route_wkt = build_route_wkt(route_coordinates)
        route_geom = func.ST_GeomFromText(route_wkt, SRID_WGS84)
        route_geog = cast(route_geom, Geography)

        # ST_Union merges overlapping polygons before intersecting with the route
        # so overlapping safety zones are never double-counted in coverage_ratio.
        unioned_boundary = func.ST_Union(SafetyZone.boundary)
        covered_geom = func.ST_Intersection(route_geom, unioned_boundary)

        stmt = select(
            func.count(SafetyZone.id).label("zone_count"),
            func.avg(SafetyZone.safety_score).label("avg_score"),
            func.ST_Length(route_geog).label("total_length_m"),
            func.ST_Length(cast(covered_geom, Geography)).label("covered_length_m"),
        ).where(
            SafetyZone.is_active.is_(True),
            SafetyZone.boundary.is_not(None),
            func.ST_Intersects(SafetyZone.boundary, route_geom),
        )

        row = self.db.execute(stmt).one()
        zone_count = int(row.zone_count or 0)
        avg_score = float(row.avg_score) if row.avg_score is not None else None

        total_length = float(row.total_length_m or 0.0)
        covered_length = float(row.covered_length_m or 0.0)
        if zone_count == 0 or total_length <= 0.0:
            coverage_ratio = 0.0
        else:
            coverage_ratio = min(1.0, max(0.0, covered_length / total_length))

        return SafetyZoneMetricsResult(
            intersecting_safety_zone_count=zone_count,
            average_safety_zone_score=avg_score,
            safety_zone_coverage_ratio=coverage_ratio,
            has_safety_zone_data=zone_count > 0,
        )

    def assess_route(
        self,
        route_coordinates: Sequence[Coordinates],
        radius_meters: float = DEFAULT_INCIDENT_RADIUS_METERS,
    ) -> SpatialAssessment:
        """Returns combined PostGIS spatial context for a candidate route."""
        incidents = self.get_nearby_incidents(route_coordinates, radius_meters=radius_meters)
        zones = self.get_safety_zone_metrics(route_coordinates)

        return SpatialAssessment(
            incident_count=incidents.incident_count,
            verified_incident_count=incidents.verified_incident_count,
            unverified_incident_count=incidents.unverified_incident_count,
            average_incident_severity=incidents.average_incident_severity,
            latest_incident_at=incidents.latest_incident_at,
            intersecting_safety_zone_count=zones.intersecting_safety_zone_count,
            average_safety_zone_score=zones.average_safety_zone_score,
            safety_zone_coverage_ratio=zones.safety_zone_coverage_ratio,
            has_incident_data=incidents.has_incident_data,
            has_safety_zone_data=zones.has_safety_zone_data,
            has_lighting_data=False,
            well_lit_segments_ratio=None,
            recent_reports_30d=incidents.recent_reports_30d,
        )
