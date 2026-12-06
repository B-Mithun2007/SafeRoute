"""Pydantic schemas for route evaluation requests and responses."""

import math
from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

TravelMode = Literal["walking", "driving"]
RiskLevel = Literal["LOW_RISK", "MODERATE_RISK", "ELEVATED_RISK", "HIGH_RISK", "UNKNOWN"]
RouteType = Literal["SAFEST", "FASTEST", "ALTERNATIVE"]
RouteTag = Literal["LOWEST_ESTIMATED_RISK", "FASTEST", "ALTERNATIVE"]
CoverageStatus = Literal["FULL", "PARTIAL", "NO_DATA"]


class Coordinates(BaseModel):
    """WGS 84 geographic coordinate pair."""

    latitude: float = Field(
        ...,
        ge=-90.0,
        le=90.0,
        description="Latitude in decimal degrees (-90 to 90).",
    )
    longitude: float = Field(
        ...,
        ge=-180.0,
        le=180.0,
        description="Longitude in decimal degrees (-180 to 180).",
    )

    @field_validator("latitude", "longitude")
    @classmethod
    def ensure_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Coordinate value must be a finite number.")
        return value


class RoutePreferences(BaseModel):
    """Optional user preferences for route safety evaluation."""

    prioritize_lighting: bool = Field(
        default=True,
        description=(
            "Prefer corridors with better street lighting when data is available "
            "(currently unsupported because street-lighting data is unavailable)."
        ),
    )
    avoid_high_incident_zones: bool = Field(
        default=True,
        description="Penalize routes passing near high-incident areas.",
    )
    max_detour_percent: float = Field(
        default=30.0,
        ge=0.0,
        le=100.0,
        description=(
            "Maximum acceptable detour percentage relative to the fastest route (0 to 100). "
            "Currently informational/filtering metadata for route comparison."
        ),
    )

    @field_validator("max_detour_percent")
    @classmethod
    def ensure_finite_detour(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("max_detour_percent must be a finite number.")
        return value


class RouteEvaluateRequest(BaseModel):
    """Request payload for POST /api/v1/routes/evaluate."""

    origin: Coordinates = Field(..., description="Starting geographic coordinates.")
    destination: Coordinates = Field(..., description="Destination geographic coordinates.")
    travel_mode: TravelMode = Field(
        default="walking",
        description="Travel mode for routing ('walking' or 'driving').",
    )
    preferences: RoutePreferences = Field(
        default_factory=RoutePreferences,
        description="Route safety preferences.",
    )

    @model_validator(mode="before")
    @classmethod
    def normalize_camel_case(cls, data: Any) -> Any:
        """Accept camelCase 'travelMode' from mobile clients if 'travel_mode' is omitted."""
        if isinstance(data, dict) and "travelMode" in data and "travel_mode" not in data:
            copied = dict(data)
            copied["travel_mode"] = copied.pop("travelMode")
            return copied
        return data

    @model_validator(mode="after")
    def validate_distinct_coordinates(self) -> "RouteEvaluateRequest":
        """Reject identical or effectively identical origin and destination coordinates."""
        if (
            abs(self.origin.latitude - self.destination.latitude) < 1e-5
            and abs(self.origin.longitude - self.destination.longitude) < 1e-5
        ):
            raise ValueError(
                "Origin and destination coordinates are identical or too close to evaluate a route."
            )
        return self


class SafetyFactors(BaseModel):
    """Spatial and environmental factors used to evaluate a route."""

    incident_count: int = Field(default=0, ge=0)
    incident_count_within_100m: int = Field(default=0, ge=0)
    verified_incident_count: int = Field(default=0, ge=0)
    unverified_incident_count: int = Field(default=0, ge=0)
    average_incident_severity: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    recent_incidents_30d: Optional[int] = Field(
        default=None,
        ge=0,
        description="Actual incidents occurring in the last 30 days (null until occurred_at is tracked).",
    )
    recent_reports_30d: Optional[int] = Field(
        default=None,
        ge=0,
        description="Community reports submitted in the last 30 days (based on reported_at).",
    )
    intersecting_safety_zone_count: int = Field(default=0, ge=0)
    safety_zone_coverage_ratio: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    average_safety_zone_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    average_zone_safety_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    well_lit_segments_ratio: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class DataCoverage(BaseModel):
    """Transparency metadata describing what data was available during evaluation."""

    has_incident_data: bool = False
    has_safety_zone_data: bool = False
    has_lighting_data: bool = False
    coverage_status: CoverageStatus = "NO_DATA"
    coverage_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    coverage_note: Optional[str] = None
    latest_incident_at: Optional[datetime] = None


class EvaluatedRoute(BaseModel):
    """Single candidate route returned by route evaluation."""

    route_id: str
    name: str
    type: RouteType
    tags: list[RouteTag] = Field(default_factory=list)
    distance_meters: float = Field(..., ge=0.0)
    estimated_duration_seconds: float = Field(..., ge=0.0)
    polyline: str
    coordinates: list[Coordinates]
    safety_score: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    risk_score: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    risk_level: RiskLevel = "UNKNOWN"
    scoring_mode: Optional[str] = None
    model_version: Optional[str] = None
    safety_factors: Optional[SafetyFactors] = None
    data_coverage: Optional[DataCoverage] = None
    explanations: list[str] = Field(default_factory=list)


class RouteEvaluationResponse(BaseModel):
    """Response payload for POST /api/v1/routes/evaluate."""

    routes: list[EvaluatedRoute]
    disclaimer: str
    evaluated_at: datetime
