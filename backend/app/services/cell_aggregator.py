"""500m Grid Cell Decomposition & Route Risk Aggregation (`grid_cell_time_band_v1`).

Implements Section 2, 3, 4, and 6 of ``docs/ml/ML_CONTRACT.md``:
  - 500 m square grid cells (``R{row:03d}C{col:03d}``) from the south-west
    corner of the configured grid box (EPSG:4326).
  - Route length share calculation along coordinate polylines.
  - Route-level aggregation from cell predictions:
      1. If model status != "OK", caller falls back to rule-based scorer.
      2. Outside-grid length counts as UNKNOWN length.
      3. If UNKNOWN cells cover > 30% of the route, return UNKNOWN.
      4. A known cell must cover >= 10% of the route to qualify.
      5. If no known cell qualifies, return UNKNOWN.
      6. Otherwise return the worst (highest) risk level among qualifying cells.
"""

import math
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.schemas.route import Coordinates, RiskLevel
from app.services.cell_model_loader import (
    CELL_MODEL_CONTRACT,
    CellGridConfig,
    CellModelLoadResult,
    DEFAULT_CELL_SIZE_METERS,
)

EARTH_M_PER_DEG_LAT = 111_320.0
OUTSIDE_GRID_CELL_ID = "OUTSIDE_GRID"

MIN_QUALIFYING_CELL_SHARE = 0.10
MAX_UNKNOWN_ROUTE_SHARE = 0.30

_RISK_SEVERITY_ORDER: Dict[RiskLevel, int] = {
    "LOW_RISK": 0,
    "MODERATE_RISK": 1,
    "HIGH_RISK": 2,
    "UNKNOWN": -1,
}
_VALID_KNOWN_RISKS = frozenset({"LOW_RISK", "MODERATE_RISK", "HIGH_RISK"})


@dataclass(frozen=True)
class CellSegmentShare:
    """Single grid cell traversed by a route and its length share."""

    cell_id: str
    length_m: float
    share: float


@dataclass(frozen=True)
class AggregatedRouteRisk:
    """Result of aggregating cell-level predictions into a route RiskLevel."""

    risk_level: RiskLevel
    unknown_share: float
    qualifying_cell_count: int
    reason: str


def compute_cells_along_route(
    route_coordinates: Sequence[Coordinates],
    grid: CellGridConfig,
    step_m: float = 50.0,
) -> List[CellSegmentShare]:
    """Computes 500m grid cells crossed by a route polyline with length shares."""
    if not route_coordinates or len(route_coordinates) < 2:
        return []

    cell_size_m = grid.cell_size_m if grid.cell_size_m > 0 else DEFAULT_CELL_SIZE_METERS
    mid_lat = (grid.min_lat + grid.max_lat) / 2.0
    m_per_deg_lng = EARTH_M_PER_DEG_LAT * math.cos(math.radians(mid_lat))
    cell_deg_lat = cell_size_m / EARTH_M_PER_DEG_LAT
    cell_deg_lng = cell_size_m / m_per_deg_lng
    n_rows = int(math.ceil((grid.max_lat - grid.min_lat) / cell_deg_lat))
    n_cols = int(math.ceil((grid.max_lng - grid.min_lng) / cell_deg_lng))
    max_lat_extent = grid.min_lat + n_rows * cell_deg_lat
    max_lng_extent = grid.min_lng + n_cols * cell_deg_lng

    def cell_for_point(lat: float, lng: float) -> str:
        if not (math.isfinite(lat) and math.isfinite(lng)):
            return OUTSIDE_GRID_CELL_ID
        if not (grid.min_lat <= lat < max_lat_extent and grid.min_lng <= lng < max_lng_extent):
            return OUTSIDE_GRID_CELL_ID
        row = int((lat - grid.min_lat) // cell_deg_lat)
        col = int((lng - grid.min_lng) // cell_deg_lng)
        if row < 0 or col < 0 or row >= n_rows or col >= n_cols:
            return OUTSIDE_GRID_CELL_ID
        return f"R{row:03d}C{col:03d}"

    lengths: Dict[str, float] = {}
    order: List[str] = []
    total_length = 0.0

    for c1, c2 in zip(route_coordinates, route_coordinates[1:]):
        dy = (c2.latitude - c1.latitude) * EARTH_M_PER_DEG_LAT
        dx = (c2.longitude - c1.longitude) * m_per_deg_lng
        seg = math.hypot(dx, dy)
        if seg <= 0.0:
            continue
        n = max(1, int(math.ceil(seg / step_m)))
        for i in range(n):
            t = (i + 0.5) / n
            lat = c1.latitude + t * (c2.latitude - c1.latitude)
            lng = c1.longitude + t * (c2.longitude - c1.longitude)
            cid = cell_for_point(lat, lng)
            if cid not in lengths:
                lengths[cid] = 0.0
                order.append(cid)
            lengths[cid] += seg / n
        total_length += seg

    if total_length <= 0.0:
        return []

    return [
        CellSegmentShare(
            cell_id=cid,
            length_m=round(lengths[cid], 1),
            share=lengths[cid] / total_length,
        )
        for cid in order
    ]


def aggregate_cell_risk(
    cell_shares: Sequence[CellSegmentShare],
    cell_predictions: Dict[str, RiskLevel],
) -> AggregatedRouteRisk:
    """Aggregates cell-level risk predictions into a route-level RiskLevel.

    Contract rules (Section 6):
      1. Outside-grid length counts as UNKNOWN length.
      2. If UNKNOWN cells cover > 30% of the route length, return UNKNOWN.
      3. A known cell must cover >= 10% of the route length to qualify.
      4. If no known cell qualifies, return UNKNOWN.
      5. Otherwise return the highest risk level among qualifying known cells.
    """
    if not cell_shares:
        return AggregatedRouteRisk(
            risk_level="UNKNOWN",
            unknown_share=1.0,
            qualifying_cell_count=0,
            reason="No route cell segments available.",
        )

    total_share = sum(max(0.0, s.share) for s in cell_shares)
    if total_share <= 0.0:
        return AggregatedRouteRisk(
            risk_level="UNKNOWN",
            unknown_share=1.0,
            qualifying_cell_count=0,
            reason="Route has zero traversable length.",
        )

    unknown_share = 0.0
    qualifying_known: List[RiskLevel] = []

    for seg in cell_shares:
        norm_share = max(0.0, seg.share) / total_share
        if seg.cell_id == OUTSIDE_GRID_CELL_ID:
            unknown_share += norm_share
            continue

        pred = cell_predictions.get(seg.cell_id, "UNKNOWN")
        if pred not in _VALID_KNOWN_RISKS:
            unknown_share += norm_share
            continue

        if norm_share >= MIN_QUALIFYING_CELL_SHARE:
            qualifying_known.append(pred)

    if unknown_share > MAX_UNKNOWN_ROUTE_SHARE:
        return AggregatedRouteRisk(
            risk_level="UNKNOWN",
            unknown_share=round(unknown_share, 4),
            qualifying_cell_count=len(qualifying_known),
            reason=f"UNKNOWN cells cover {unknown_share:.0%} of the route (> 30% threshold).",
        )

    if not qualifying_known:
        return AggregatedRouteRisk(
            risk_level="UNKNOWN",
            unknown_share=round(unknown_share, 4),
            qualifying_cell_count=0,
            reason="No known cell covers at least 10% of the route.",
        )

    worst_risk = max(qualifying_known, key=lambda r: _RISK_SEVERITY_ORDER[r])
    return AggregatedRouteRisk(
        risk_level=worst_risk,
        unknown_share=round(unknown_share, 4),
        qualifying_cell_count=len(qualifying_known),
        reason=f"Aggregated worst risk across {len(qualifying_known)} qualifying cell(s).",
    )


def predict_cells_from_loaded_artifact(
    cell_result: CellModelLoadResult,
    cell_ids: Sequence[str],
    time_band: str,
) -> Optional[Dict[str, RiskLevel]]:
    """Predicts cell risks using either `ml.src.predict.predict_cell_risk` (if installed)
    or the validated loaded `CellModelLoadResult` artifact.

    Returns None when the model is unavailable or prediction fails (caller falls
    back to rule-based scoring).
    """
    if cell_result.model is None or cell_result.metadata is None:
        return None

    # Prefer teammate's ml.src.predict.predict_cell_risk when available in workspace
    try:
        from ml.src.predict import predict_cell_risk  # type: ignore[import-not-found]

        resp: Dict[str, Any] = predict_cell_risk(
            cells=list(cell_ids),
            time_band=time_band,
            model_path=str(cell_result.model_path),
            allow_synthetic=True,
        )
        if not isinstance(resp, dict) or resp.get("contract") != CELL_MODEL_CONTRACT:
            return None
        if resp.get("status") != "OK":
            return None

        out: Dict[str, RiskLevel] = {}
        for entry in resp.get("cells", []):
            cid = entry.get("cell_id")
            lvl = entry.get("risk_level")
            if isinstance(cid, str):
                out[cid] = lvl if lvl in _VALID_KNOWN_RISKS else "UNKNOWN"
        return out
    except ImportError:
        pass
    except Exception:
        return None

    # Standalone backend prediction using validated CellModelLoadResult
    meta = cell_result.metadata
    feature_store = cell_result.feature_store or {}
    band = time_band.upper()
    predictions: Dict[str, RiskLevel] = {}

    for cid in cell_ids:
        if cid == OUTSIDE_GRID_CELL_ID or cid not in meta.covered_cells:
            predictions[cid] = "UNKNOWN"
            continue

        row = feature_store.get((cid, band))
        if row is None:
            row = feature_store.get(f"{cid}:{band}")
        if row is None and isinstance(feature_store.get(cid), dict):
            row = feature_store[cid].get(band)

        if row is None:
            predictions[cid] = "UNKNOWN"
            continue

        try:
            if isinstance(row, dict):
                vec = [float(row[name]) for name in meta.feature_names]
            else:
                vec = [float(v) for v in row]
            if len(vec) != len(meta.feature_names):
                predictions[cid] = "UNKNOWN"
                continue
            pred = cell_result.model.predict([vec])[0]
            predictions[cid] = pred if isinstance(pred, str) and pred in _VALID_KNOWN_RISKS else "UNKNOWN"
        except Exception:
            predictions[cid] = "UNKNOWN"

    return predictions
