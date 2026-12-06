"""Configurable OSRM routing client and encoded polyline decoder.

Calls an OSRM HTTP API instance configured via environment variables:
  - OSRM_BASE_URL (default: http://router.project-osrm.org)
  - OSRM_TIMEOUT_SECONDS (default: 10.0)
  - OSRM_SUPPORTED_MODES (optional comma-separated list, e.g. 'walking,driving')

Never fabricates routes on failure and never silently substitutes driving
routing when walking routing is requested.
"""

import os
from dataclasses import dataclass
from typing import Dict, List, Optional, Set

import httpx

from app.schemas.route import Coordinates, TravelMode

_DEFAULT_OSRM_BASE_URL = "http://router.project-osrm.org"
_DEFAULT_OSRM_TIMEOUT_SECONDS = 10.0
_DEFAULT_SUPPORTED_MODES: Set[str] = {"driving"}

_MODE_TO_OSRM_PROFILE: Dict[str, str] = {
    "walking": "foot",
    "driving": "driving",
}


class OSRMServiceError(Exception):
    """Base exception for OSRM routing failures."""


class OSRMUnsupportedModeError(OSRMServiceError):
    """Raised when the requested travel mode is not supported by the provider."""


class OSRMTimeoutError(OSRMServiceError):
    """Raised when the OSRM service times out."""


class OSRMConnectionError(OSRMServiceError):
    """Raised when the OSRM service cannot be reached."""


class OSRMNoRouteError(OSRMServiceError):
    """Raised when OSRM finds no valid route between origin and destination."""


class OSRMInvalidResponseError(OSRMServiceError):
    """Raised when OSRM returns malformed or unexpected data."""


@dataclass(frozen=True)
class OSRMRoute:
    """Parsed candidate route returned by OSRM."""

    distance_meters: float
    duration_seconds: float
    polyline: str
    coordinates: List[Coordinates]


def decode_polyline(encoded: str, precision: int = 5) -> List[Coordinates]:
    """Decodes an encoded polyline string (precision 5 by default) into Coordinates.

    Implements the standard Encoded Polyline Algorithm Format used by OSRM
    when requested with ``geometries=polyline``.
    """
    if not encoded:
        raise OSRMInvalidResponseError("OSRM returned an empty route polyline.")

    coordinates: List[Coordinates] = []
    index = 0
    lat = 0
    lng = 0
    factor = 10 ** precision
    length = len(encoded)

    try:
        while index < length:
            for is_lng in (False, True):
                shift = 0
                result = 0
                while True:
                    if index >= length:
                        raise ValueError("Truncated polyline sequence.")
                    byte = ord(encoded[index]) - 63
                    index += 1
                    if byte < 0:
                        raise ValueError("Invalid character in polyline.")
                    result |= (byte & 0x1F) << shift
                    shift += 5
                    if byte < 0x20:
                        break
                delta = ~(result >> 1) if (result & 1) else (result >> 1)
                if is_lng:
                    lng += delta
                else:
                    lat += delta
            coordinates.append(
                Coordinates(
                    latitude=round(lat / factor, precision),
                    longitude=round(lng / factor, precision),
                )
            )
    except Exception as exc:
        raise OSRMInvalidResponseError(f"Failed to decode OSRM polyline: {exc}") from exc

    if len(coordinates) < 2:
        raise OSRMInvalidResponseError("Decoded polyline must contain at least 2 points.")

    return coordinates


def _parse_supported_modes(raw: Optional[str]) -> Set[str]:
    # Default to 'driving' only because the public router.project-osrm.org server
    # only provides a driving profile and would otherwise silently route /foot/
    # requests over car roads. Enable 'walking' only when a genuine foot-profile
    # OSRM server is configured via OSRM_BASE_URL and OSRM_SUPPORTED_MODES.
    if not raw or not raw.strip():
        return set(_DEFAULT_SUPPORTED_MODES)
    parsed = {item.strip().lower() for item in raw.split(",") if item.strip()}
    unknown_modes = parsed - set(_MODE_TO_OSRM_PROFILE.keys())
    if unknown_modes:
        raise OSRMUnsupportedModeError(
            f"Unsupported mode(s) configured in OSRM_SUPPORTED_MODES: {sorted(unknown_modes)}. "
            f"Supported profiles: {sorted(_MODE_TO_OSRM_PROFILE.keys())}."
        )
    return parsed


def _is_public_driving_only_osrm(base_url: str) -> bool:
    return "router.project-osrm.org" in base_url.lower()


class OSRMService:
    """Reusable HTTP client wrapper for OSRM route queries."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        timeout_seconds: Optional[float] = None,
        supported_modes: Optional[Set[str]] = None,
        client: Optional[httpx.Client] = None,
    ) -> None:
        raw_base = base_url if base_url is not None else os.getenv("OSRM_BASE_URL", _DEFAULT_OSRM_BASE_URL)
        self.base_url = raw_base.rstrip("/")

        if timeout_seconds is not None:
            self.timeout_seconds = float(timeout_seconds)
        else:
            raw_timeout = os.getenv("OSRM_TIMEOUT_SECONDS", str(_DEFAULT_OSRM_TIMEOUT_SECONDS))
            try:
                self.timeout_seconds = float(raw_timeout)
            except ValueError:
                self.timeout_seconds = _DEFAULT_OSRM_TIMEOUT_SECONDS

        if supported_modes is not None:
            normalized = {m.strip().lower() for m in supported_modes if m.strip()}
            unknown = normalized - set(_MODE_TO_OSRM_PROFILE.keys())
            if unknown:
                raise OSRMUnsupportedModeError(
                    f"Unsupported travel mode(s) in supported_modes: {sorted(unknown)}."
                )
            self.supported_modes = normalized
        else:
            self.supported_modes = _parse_supported_modes(os.getenv("OSRM_SUPPORTED_MODES"))

        # Guard: public router.project-osrm.org only serves a driving profile.
        # Walking requires an explicitly configured non-public foot-profile OSRM server.
        if "walking" in self.supported_modes and _is_public_driving_only_osrm(self.base_url):
            self.supported_modes.discard("walking")

        self._owns_client = client is None
        self._client = client or httpx.Client(
            base_url=self.base_url,
            timeout=httpx.Timeout(self.timeout_seconds),
            headers={"Accept": "application/json"},
        )

    def close(self) -> None:
        """Closes the underlying HTTP client if owned by this instance."""
        if self._owns_client:
            self._client.close()

    def get_routes(
        self,
        origin: Coordinates,
        destination: Coordinates,
        travel_mode: TravelMode = "walking",
    ) -> List[OSRMRoute]:
        """Fetches alternative routes between origin and destination from OSRM."""
        mode = travel_mode.lower()
        if mode not in _MODE_TO_OSRM_PROFILE or mode not in self.supported_modes:
            raise OSRMUnsupportedModeError(
                f"Travel mode '{travel_mode}' is not supported by the configured routing provider."
            )

        profile = _MODE_TO_OSRM_PROFILE[mode]
        path = (
            f"/route/v1/{profile}/"
            f"{origin.longitude},{origin.latitude};{destination.longitude},{destination.latitude}"
        )
        params = {
            "alternatives": "true",
            "overview": "full",
            "geometries": "polyline",
        }

        try:
            response = self._client.get(path, params=params)
        except httpx.TimeoutException as exc:
            raise OSRMTimeoutError(
                f"OSRM routing request timed out after {self.timeout_seconds}s."
            ) from exc
        except httpx.RequestError as exc:
            raise OSRMConnectionError(
                "Unable to connect to OSRM routing service."
            ) from exc

        try:
            payload = response.json()
        except ValueError as exc:
            raise OSRMInvalidResponseError(
                f"OSRM returned non-JSON response (HTTP {response.status_code})."
            ) from exc

        if not isinstance(payload, dict):
            raise OSRMInvalidResponseError("OSRM response payload must be a JSON object.")

        code = payload.get("code")
        message = payload.get("message", "")

        if response.status_code >= 400:
            if code in ("NoRoute", "NoSegment"):
                raise OSRMNoRouteError("No route found between the specified coordinates.")
            if code in ("InvalidUrl", "InvalidOptions") or "profile" in str(message).lower():
                raise OSRMUnsupportedModeError(
                    f"Routing provider rejected travel mode '{travel_mode}'."
                )
            raise OSRMInvalidResponseError(
                f"OSRM error (HTTP {response.status_code}): {code or 'Unknown'}"
            )

        if code in ("NoRoute", "NoSegment"):
            raise OSRMNoRouteError("No route found between the specified coordinates.")

        if code != "Ok":
            raise OSRMInvalidResponseError(f"OSRM returned status code '{code}'.")

        raw_routes = payload.get("routes")
        if not isinstance(raw_routes, list) or len(raw_routes) == 0:
            raise OSRMNoRouteError("OSRM returned no candidate routes.")

        parsed_routes: List[OSRMRoute] = []
        for idx, route in enumerate(raw_routes):
            if not isinstance(route, dict):
                raise OSRMInvalidResponseError(f"Invalid route entry at index {idx}.")
            distance = route.get("distance")
            duration = route.get("duration")
            geometry = route.get("geometry")

            if not isinstance(distance, (int, float)) or not isinstance(duration, (int, float)):
                raise OSRMInvalidResponseError(
                    f"Missing numeric distance/duration in OSRM route {idx}."
                )
            if not isinstance(geometry, str) or not geometry:
                raise OSRMInvalidResponseError(
                    f"Missing encoded polyline geometry in OSRM route {idx}."
                )

            coords = decode_polyline(geometry, precision=5)
            parsed_routes.append(
                OSRMRoute(
                    distance_meters=float(distance),
                    duration_seconds=float(duration),
                    polyline=geometry,
                    coordinates=coords,
                )
            )

        return parsed_routes
