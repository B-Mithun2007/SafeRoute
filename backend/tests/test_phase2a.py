"""Phase 2A unit tests: route schemas, get_current_user, polyline decoding, and OSRMService."""

import json
import unittest
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import ValidationError

from app.core.security import create_access_token, get_current_user
from app.schemas.route import Coordinates, RouteEvaluateRequest
from app.services.osrm_service import (
    OSRMConnectionError,
    OSRMInvalidResponseError,
    OSRMNoRouteError,
    OSRMService,
    OSRMTimeoutError,
    OSRMUnsupportedModeError,
    decode_polyline,
)


class TestRouteSchemas(unittest.TestCase):
    def test_valid_coordinate_request(self) -> None:
        req = RouteEvaluateRequest(
            origin=Coordinates(latitude=37.7749, longitude=-122.4194),
            destination=Coordinates(latitude=37.7897, longitude=-122.4014),
            travel_mode="walking",
        )
        self.assertEqual(req.origin.latitude, 37.7749)
        self.assertEqual(req.destination.longitude, -122.4014)
        self.assertEqual(req.travel_mode, "walking")
        self.assertTrue(req.preferences.prioritize_lighting)
        self.assertTrue(req.preferences.avoid_high_incident_zones)
        self.assertEqual(req.preferences.max_detour_percent, 30.0)

    def test_valid_camel_case_travel_mode_alias(self) -> None:
        req = RouteEvaluateRequest.model_validate(
            {
                "origin": {"latitude": 12.9716, "longitude": 77.5946},
                "destination": {"latitude": 12.9352, "longitude": 77.6245},
                "travelMode": "driving",
                "preferences": {"max_detour_percent": 25},
            }
        )
        self.assertEqual(req.travel_mode, "driving")
        self.assertEqual(req.preferences.max_detour_percent, 25.0)

    def test_invalid_latitude_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            Coordinates(latitude=91.0, longitude=0.0)
        with self.assertRaises(ValidationError):
            Coordinates(latitude=-90.1, longitude=0.0)
        with self.assertRaises(ValidationError):
            Coordinates(latitude=float("nan"), longitude=0.0)

    def test_invalid_longitude_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            Coordinates(latitude=0.0, longitude=180.5)
        with self.assertRaises(ValidationError):
            Coordinates(latitude=0.0, longitude=-181.0)

    def test_invalid_max_detour_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            RouteEvaluateRequest(
                origin=Coordinates(latitude=10.0, longitude=20.0),
                destination=Coordinates(latitude=10.1, longitude=20.1),
                preferences={"max_detour_percent": 150.0},
            )


class TestPolylineDecoder(unittest.TestCase):
    def test_decode_standard_precision5_polyline(self) -> None:
        # Standard Google Encoded Polyline test vector:
        # (38.5, -120.2), (40.7, -120.95), (43.252, -126.453)
        encoded = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
        coords = decode_polyline(encoded, precision=5)
        self.assertEqual(len(coords), 3)
        self.assertAlmostEqual(coords[0].latitude, 38.5, places=5)
        self.assertAlmostEqual(coords[0].longitude, -120.2, places=5)
        self.assertAlmostEqual(coords[1].latitude, 40.7, places=5)
        self.assertAlmostEqual(coords[1].longitude, -120.95, places=5)
        self.assertAlmostEqual(coords[2].latitude, 43.252, places=5)
        self.assertAlmostEqual(coords[2].longitude, -126.453, places=5)

    def test_decode_empty_or_truncated_polyline_raises(self) -> None:
        with self.assertRaises(OSRMInvalidResponseError):
            decode_polyline("")
        with self.assertRaises(OSRMInvalidResponseError):
            decode_polyline("_p~iF~ps")


class TestOSRMService(unittest.TestCase):
    def setUp(self) -> None:
        self.origin = Coordinates(latitude=38.5, longitude=-120.2)
        self.destination = Coordinates(latitude=43.252, longitude=-126.453)

    def test_multiple_route_response_parsing(self) -> None:
        captured_urls = []

        def handler(request: httpx.Request) -> httpx.Response:
            captured_urls.append(str(request.url))
            return httpx.Response(
                200,
                json={
                    "code": "Ok",
                    "routes": [
                        {
                            "distance": 1850.4,
                            "duration": 1320.0,
                            "geometry": "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
                        },
                        {
                            "distance": 2120.0,
                            "duration": 1510.5,
                            "geometry": "_p~iF~ps|U_ulLnnqC",
                        },
                    ],
                },
            )

        client = httpx.Client(
            base_url="https://mock-osrm.local",
            transport=httpx.MockTransport(handler),
        )
        service = OSRMService(
            base_url="https://mock-osrm.local",
            supported_modes={"walking", "driving"},
            client=client,
        )
        routes = service.get_routes(self.origin, self.destination, travel_mode="walking")

        self.assertEqual(len(routes), 2)
        self.assertEqual(routes[0].distance_meters, 1850.4)
        self.assertEqual(routes[0].duration_seconds, 1320.0)
        self.assertEqual(len(routes[0].coordinates), 3)
        self.assertEqual(routes[1].distance_meters, 2120.0)
        self.assertEqual(len(routes[1].coordinates), 2)
        self.assertIn("/route/v1/foot/", captured_urls[0])
        self.assertIn("alternatives=true", captured_urls[0])
        self.assertIn("overview=full", captured_urls[0])
        self.assertIn("geometries=polyline", captured_urls[0])

    def test_osrm_timeout_raises(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout("Timed out", request=request)

        client = httpx.Client(
            base_url="https://mock-osrm.local",
            transport=httpx.MockTransport(handler),
        )
        service = OSRMService(base_url="https://mock-osrm.local", timeout_seconds=2.5, client=client)

        with self.assertRaises(OSRMTimeoutError):
            service.get_routes(self.origin, self.destination, travel_mode="driving")

    def test_osrm_connection_error_raises(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("Connection refused", request=request)

        client = httpx.Client(
            base_url="https://mock-osrm.local",
            transport=httpx.MockTransport(handler),
        )
        service = OSRMService(base_url="https://mock-osrm.local", client=client)

        with self.assertRaises(OSRMConnectionError):
            service.get_routes(self.origin, self.destination, travel_mode="driving")

    def test_osrm_no_route_response_raises(self) -> None:
        def handler(_request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={"code": "NoRoute", "routes": []})

        client = httpx.Client(
            base_url="https://mock-osrm.local",
            transport=httpx.MockTransport(handler),
        )
        service = OSRMService(base_url="https://mock-osrm.local", client=client)

        with self.assertRaises(OSRMNoRouteError):
            service.get_routes(self.origin, self.destination, travel_mode="driving")

    def test_unsupported_travel_mode_never_falls_back_to_driving(self) -> None:
        called = False

        def handler(_request: httpx.Request) -> httpx.Response:
            nonlocal called
            called = True
            return httpx.Response(200, json={"code": "Ok", "routes": []})

        client = httpx.Client(
            base_url="https://mock-osrm.local",
            transport=httpx.MockTransport(handler),
        )
        service = OSRMService(
            base_url="https://mock-osrm.local",
            supported_modes={"driving"},
            client=client,
        )

        with self.assertRaises(OSRMUnsupportedModeError):
            service.get_routes(self.origin, self.destination, travel_mode="walking")
        self.assertFalse(called)


class TestGetCurrentUserDependency(unittest.TestCase):
    def test_valid_token_returns_active_user(self) -> None:
        token = create_access_token({"sub": "usr_test_123", "email": "user@example.com"})
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        mock_db = MagicMock()
        fake_user = SimpleNamespace(id="usr_test_123", email="user@example.com", is_active=True)
        mock_db.scalar.return_value = fake_user

        user = get_current_user(credentials=creds, db=mock_db)
        self.assertEqual(user.id, "usr_test_123")

    def test_missing_or_expired_token_returns_401(self) -> None:
        mock_db = MagicMock()
        with self.assertRaises(HTTPException) as ctx_missing:
            get_current_user(credentials=None, db=mock_db)
        self.assertEqual(ctx_missing.exception.status_code, 401)

        expired = create_access_token(
            {"sub": "usr_test_123"},
            expires_delta=timedelta(minutes=-5),
        )
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=expired)
        with self.assertRaises(HTTPException) as ctx_expired:
            get_current_user(credentials=creds, db=mock_db)
        self.assertEqual(ctx_expired.exception.status_code, 401)

    def test_inactive_user_returns_403(self) -> None:
        token = create_access_token({"sub": "usr_inactive"})
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        mock_db = MagicMock()
        mock_db.scalar.return_value = SimpleNamespace(id="usr_inactive", is_active=False)

        with self.assertRaises(HTTPException) as ctx:
            get_current_user(credentials=creds, db=mock_db)
        self.assertEqual(ctx.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
