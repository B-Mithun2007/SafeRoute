"""Route evaluation endpoint: POST /api/v1/routes/evaluate."""

from datetime import datetime, timezone
from functools import lru_cache
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.route import (
    EvaluatedRoute,
    RiskLevel,
    RouteEvaluateRequest,
    RouteEvaluationResponse,
    RouteTag,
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


MEANINGFUL_SAFETY_SCORE_DIFF = 5.0
_RISK_LEVEL_ORDER: dict[RiskLevel, int] = {
    "LOW_RISK": 0,
    "MODERATE_RISK": 1,
    "ELEVATED_RISK": 2,
    "HIGH_RISK": 3,
    "UNKNOWN": 4,
}


def get_osrm_service() -> OSRMService:
    """FastAPI dependency returning a configured OSRMService instance."""
    return OSRMService()


@lru_cache(maxsize=1)
def get_safety_scorer() -> SafetyScorer:
    """FastAPI dependency returning a cached SafetyScorer instance (loads ML model once)."""
    return SafetyScorer()


def _select_meaningfully_safest_index(evaluations: List[SafetyEvaluationResult]) -> Optional[int]:
    """Returns the index of the lowest-risk route only when meaningfully safer.

    - Never selects an UNKNOWN route.
    - Never uses duration/speed as a tie-breaker to invent a SAFEST route.
    - Requires either >= 5.0 point safety_score lead OR a strictly lower risk_level
      compared to the next-best known-risk candidate.
    """
    known_indices = [
        i for i, ev in enumerate(evaluations) if ev.risk_level != "UNKNOWN"
    ]
    if not known_indices:
        return None

    ranked_known = sorted(
        known_indices,
        key=lambda i: (
            _RISK_LEVEL_ORDER[evaluations[i].risk_level],
            -(evaluations[i].safety_score if evaluations[i].safety_score is not None else -1.0),
            i,
        ),
    )

    if len(ranked_known) == 1:
        return ranked_known[0]

    best_idx = ranked_known[0]
    second_idx = ranked_known[1]
    best_ev = evaluations[best_idx]
    second_ev = evaluations[second_idx]

    if _RISK_LEVEL_ORDER[best_ev.risk_level] < _RISK_LEVEL_ORDER[second_ev.risk_level]:
        return best_idx

    if (
        best_ev.safety_score is not None
        and second_ev.safety_score is not None
        and (best_ev.safety_score - second_ev.safety_score) >= MEANINGFUL_SAFETY_SCORE_DIFF
    ):
        return best_idx

    return None


def classify_and_rank_routes(
    osrm_routes: List[OSRMRoute],
    evaluations: List[SafetyEvaluationResult],
) -> List[EvaluatedRoute]:
    """Classifies candidate routes with non-exclusive tags and backward-compatible type.

    Rules:
      - FASTEST is assigned independently to the shortest-duration route.
      - LOWEST_ESTIMATED_RISK (SAFEST) is assigned ONLY when a known-risk route
        has a meaningful risk advantage (>= 5.0 points or lower risk_level).
      - A route may carry both ['LOWEST_ESTIMATED_RISK', 'FASTEST'] tags.
      - Tied routes or all-UNKNOWN routes never produce a false SAFEST label.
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

    safest_idx = _select_meaningfully_safest_index(evaluations)

    evaluated_routes: List[EvaluatedRoute] = []
    alt_counter = 1
    for i, (osrm_route, ev) in enumerate(zip(osrm_routes, evaluations)):
        is_safest = safest_idx is not None and i == safest_idx
        is_fastest = i == fastest_idx

        tags: List[RouteTag] = []
        if is_safest:
            tags.append("LOWEST_ESTIMATED_RISK")
        if is_fastest:
            tags.append("FASTEST")
        if not tags:
            tags.append("ALTERNATIVE")

        if is_safest and is_fastest:
            route_type: RouteType = "SAFEST"
            name = "Lowest Estimated Risk & Fastest Route"
        elif is_safest:
            route_type = "SAFEST"
            name = "Lowest Estimated Risk Route"
        elif is_fastest:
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
                tags=tags,
                distance_meters=osrm_route.distance_meters,
                estimated_duration_seconds=osrm_route.duration_seconds,
                polyline=osrm_route.polyline,
                coordinates=osrm_route.coordinates,
                safety_score=ev.safety_score,
                risk_score=ev.risk_score,
                risk_level=ev.risk_level,
                scoring_mode=ev.scoring_mode,
                model_version=ev.model_version,
                safety_factors=ev.safety_factors,
                data_coverage=ev.data_coverage,
                explanations=ev.explanations,
            )
        )

    # Sort known-risk routes ahead of UNKNOWN routes; preserve deterministic tie-breaking
    evaluated_routes.sort(
        key=lambda r: (
            1 if r.risk_level == "UNKNOWN" else 0,
            _RISK_LEVEL_ORDER[r.risk_level],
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
                route_coordinates=candidate.coordinates,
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
