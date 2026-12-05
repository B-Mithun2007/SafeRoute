"""Route evaluation endpoint: POST /api/v1/routes/evaluate."""

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.route import (
    EvaluatedRoute,
    RouteEvaluateRequest,
    RouteEvaluationResponse,
    RouteType,
)
from app.services.osrm_service import (
    OSRMConnectionError,
    OSRMInvalidResponseError,
    OSRMNoRouteError,
    OSRMRoute,
    OSRMService,
    OSRMTimeoutError,
    OSRMUnsupportedModeError,
)
from app.services.safety_scorer import SAFETY_DISCLAIMER, SafetyEvaluationResult, SafetyScorer
from app.services.spatial_service import SpatialService, SpatialValidationError

router = APIRouter(tags=["Routes"])


def get_osrm_service() -> OSRMService:
    """FastAPI dependency returning a configured OSRMService instance."""
    return OSRMService()


def get_safety_scorer() -> SafetyScorer:
    """FastAPI dependency returning a configured SafetyScorer instance."""
    return SafetyScorer()


def classify_and_rank_routes(
    osrm_routes: List[OSRMRoute],
    evaluations: List[SafetyEvaluationResult],
) -> List[EvaluatedRoute]:
    """Classifies candidate routes as SAFEST, FASTEST, or ALTERNATIVE and ranks them.

    Rules:
      - FASTEST is the candidate with the shortest duration (tie-break: distance, index).
      - SAFEST is assigned ONLY when at least one candidate has known safety scores
        (risk_level != "UNKNOWN" and safety_score is not None).
      - When all candidates are UNKNOWN, no SAFEST route is invented.
      - Known-score routes are ranked ahead of UNKNOWN routes.
    """
    if not osrm_routes:
        return []

    fastest_idx = min(
        range(len(osrm_routes)),
        key=lambda i: (
            osrm_routes[i].duration_seconds,
            osrm_routes[i].distance_meters,
            i,
        ),
    )

    known_indices = [
        i
        for i, ev in enumerate(evaluations)
        if ev.risk_level != "UNKNOWN" and ev.safety_score is not None
    ]
    safest_idx: Optional[int] = None
    if known_indices:
        safest_idx = max(
            known_indices,
            key=lambda i: (
                evaluations[i].safety_score if evaluations[i].safety_score is not None else -1.0,
                -osrm_routes[i].duration_seconds,
                -osrm_routes[i].distance_meters,
                -i,
            ),
        )

    evaluated_routes: List[EvaluatedRoute] = []
    alt_counter = 1
    for i, (osrm_route, ev) in enumerate(zip(osrm_routes, evaluations)):
        if safest_idx is not None and i == safest_idx:
            route_type: RouteType = "SAFEST"
            name = "Lowest Estimated Risk Route"
        elif i == fastest_idx:
            route_type = "FASTEST"
            name = "Fastest Route"
        else:
            route_type = "ALTERNATIVE"
            name = f"Alternative Route {alt_counter}"
            alt_counter += 1

        evaluated_routes.append(
            EvaluatedRoute(
                route_id=f"osrm_route_{i}",
                name=name,
                type=route_type,
                distance_meters=osrm_route.distance_meters,
                estimated_duration_seconds=osrm_route.duration_seconds,
                polyline=osrm_route.polyline,
                coordinates=osrm_route.coordinates,
                safety_score=ev.safety_score,
                risk_score=ev.risk_score,
                risk_level=ev.risk_level,
                scoring_mode=ev.scoring_mode,
                safety_factors=ev.safety_factors,
                data_coverage=ev.data_coverage,
                explanations=ev.explanations,
            )
        )

    # Sort known-score routes ahead of UNKNOWN routes; preserve deterministic tie-breaking
    evaluated_routes.sort(
        key=lambda r: (
            1 if (r.risk_level == "UNKNOWN" or r.safety_score is None) else 0,
            -(r.safety_score if r.safety_score is not None else -1.0),
            r.estimated_duration_seconds,
            r.distance_meters,
        )
    )
    return evaluated_routes


@router.post(
    "/evaluate",
    response_model=RouteEvaluationResponse,
    status_code=status.HTTP_200_OK,
    summary="Evaluate alternative routes for safety",
    description=(
        "Fetches alternative routes from OSRM, queries PostGIS spatial context "
        "(nearby incidents and safety zones), scores each route using the "
        "SafetyScorer, and ranks candidates without fabricating missing data."
    ),
)
def evaluate_routes(
    payload: RouteEvaluateRequest,
    current_user: User = Depends(get_current_user),  # noqa: ARG001 — enforces JWT auth
    db: Session = Depends(get_db),
    osrm_service: OSRMService = Depends(get_osrm_service),
    safety_scorer: SafetyScorer = Depends(get_safety_scorer),
) -> RouteEvaluationResponse:
    """Evaluates candidate routes between origin and destination."""
    try:
        osrm_routes = osrm_service.get_routes(
            origin=payload.origin,
            destination=payload.destination,
            travel_mode=payload.travel_mode,
        )
    except OSRMUnsupportedModeError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except OSRMNoRouteError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except OSRMTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Routing service timed out. Please try again.",
        ) from exc
    except OSRMConnectionError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Routing service is currently unavailable.",
        ) from exc
    except OSRMInvalidResponseError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Routing service returned an invalid response.",
        ) from exc
    finally:
        osrm_service.close()

    spatial_service = SpatialService(db)
    evaluations: List[SafetyEvaluationResult] = []
    try:
        for candidate in osrm_routes:
            assessment = spatial_service.assess_route(candidate.coordinates)
            score_result = safety_scorer.score_route(
                assessment=assessment,
                preferences=payload.preferences,
            )
            evaluations.append(score_result)
    except SpatialValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to evaluate spatial route safety.",
        ) from exc

    ranked_routes = classify_and_rank_routes(osrm_routes, evaluations)
    return RouteEvaluationResponse(
        routes=ranked_routes,
        disclaimer=SAFETY_DISCLAIMER,
        evaluated_at=datetime.now(timezone.utc),
    )
