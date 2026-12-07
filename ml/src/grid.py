"""Square grid over the project bounding box.

Cells are ~cell_size_m squares built with a local equirectangular projection
(accurate to well under 1% over a city-sized box). Cell ids look like
``R012C034`` (row counted from the south edge, column from the west edge).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import numpy as np

from ml.src.config import DEFAULT_GRID, GridSpec

EARTH_M_PER_DEG_LAT = 111_320.0


@dataclass(frozen=True)
class Grid:
    spec: GridSpec = DEFAULT_GRID

    # -- geometry helpers -------------------------------------------------
    @property
    def _m_per_deg_lng(self) -> float:
        mid_lat = (self.spec.min_lat + self.spec.max_lat) / 2.0
        return EARTH_M_PER_DEG_LAT * math.cos(math.radians(mid_lat))

    @property
    def cell_deg_lat(self) -> float:
        return self.spec.cell_size_m / EARTH_M_PER_DEG_LAT

    @property
    def cell_deg_lng(self) -> float:
        return self.spec.cell_size_m / self._m_per_deg_lng

    @property
    def n_rows(self) -> int:
        return int(math.ceil((self.spec.max_lat - self.spec.min_lat) / self.cell_deg_lat))

    @property
    def n_cols(self) -> int:
        return int(math.ceil((self.spec.max_lng - self.spec.min_lng) / self.cell_deg_lng))

    @property
    def n_cells(self) -> int:
        return self.n_rows * self.n_cols

    # -- ids ----------------------------------------------------------------
    @staticmethod
    def make_id(row: int, col: int) -> str:
        return f"R{row:03d}C{col:03d}"

    @staticmethod
    def parse_id(cell_id: str) -> Optional[Tuple[int, int]]:
        if not isinstance(cell_id, str) or len(cell_id) != 8 or cell_id[0] != "R" or cell_id[4] != "C":
            return None
        try:
            return int(cell_id[1:4]), int(cell_id[5:8])
        except ValueError:
            return None

    def is_valid_id(self, cell_id: str) -> bool:
        parsed = self.parse_id(cell_id)
        if parsed is None:
            return False
        row, col = parsed
        return 0 <= row < self.n_rows and 0 <= col < self.n_cols

    def all_cell_ids(self) -> List[str]:
        return [self.make_id(r, c) for r in range(self.n_rows) for c in range(self.n_cols)]

    # -- point -> cell -------------------------------------------------------
    @property
    def extent(self) -> Tuple[float, float, float, float]:
        """(min_lat, min_lng, max_lat, max_lng) covered by whole cells (>= the configured box)."""
        s = self.spec
        return (s.min_lat, s.min_lng, s.min_lat + self.n_rows * self.cell_deg_lat, s.min_lng + self.n_cols * self.cell_deg_lng)

    def contains(self, lat: float, lng: float) -> bool:
        a, b, c, d = self.extent
        return a <= lat < c and b <= lng < d

    def cell_for_point(self, lat: float, lng: float) -> Optional[str]:
        """Cell id for a point, or None when outside the grid. Never snaps."""
        if lat is None or lng is None or not (math.isfinite(lat) and math.isfinite(lng)):
            return None
        if not self.contains(lat, lng):
            return None
        row = int((lat - self.spec.min_lat) // self.cell_deg_lat)
        col = int((lng - self.spec.min_lng) // self.cell_deg_lng)
        if row >= self.n_rows or col >= self.n_cols:
            return None
        return self.make_id(row, col)

    def cells_for_points(self, lats: Sequence[float], lngs: Sequence[float]) -> List[Optional[str]]:
        return [self.cell_for_point(float(a), float(b)) for a, b in zip(lats, lngs)]

    # -- cell -> geometry ----------------------------------------------------
    def cell_bounds(self, cell_id: str) -> Tuple[float, float, float, float]:
        """(min_lat, min_lng, max_lat, max_lng) of a cell."""
        parsed = self.parse_id(cell_id)
        if parsed is None or not self.is_valid_id(cell_id):
            raise ValueError(f"Invalid cell id: {cell_id!r}")
        row, col = parsed
        min_lat = self.spec.min_lat + row * self.cell_deg_lat
        min_lng = self.spec.min_lng + col * self.cell_deg_lng
        return (min_lat, min_lng, min_lat + self.cell_deg_lat, min_lng + self.cell_deg_lng)

    def cell_centroid(self, cell_id: str) -> Tuple[float, float]:
        a, b, c, d = self.cell_bounds(cell_id)
        return ((a + c) / 2.0, (b + d) / 2.0)

    def cell_geojson(self, cell_id: str) -> Dict:
        a, b, c, d = self.cell_bounds(cell_id)
        ring = [[b, a], [d, a], [d, c], [b, c], [b, a]]
        return {"type": "Polygon", "coordinates": [ring]}

    def neighbours(self, cell_id: str) -> List[str]:
        """The up-to-8 surrounding cells inside the grid."""
        parsed = self.parse_id(cell_id)
        if parsed is None:
            return []
        row, col = parsed
        out = []
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                r, c = row + dr, col + dc
                if 0 <= r < self.n_rows and 0 <= c < self.n_cols:
                    out.append(self.make_id(r, c))
        return out

    # -- route helper (optional for backend; PostGIS can do the same) --------
    def cells_along_line(
        self, coords: Iterable[Tuple[float, float]], step_m: float = 50.0
    ) -> List[Dict[str, float]]:
        """Cells crossed by a (lat, lng) polyline with the share of length in each.

        Returns [{"cell_id": ..., "length_m": ..., "share": ...}] in first-visit order.
        Length outside the grid is reported under cell_id "OUTSIDE_GRID".
        """
        pts = [(float(a), float(b)) for a, b in coords]
        lengths: Dict[str, float] = {}
        order: List[str] = []
        total = 0.0
        for (lat1, lng1), (lat2, lng2) in zip(pts, pts[1:]):
            dy = (lat2 - lat1) * EARTH_M_PER_DEG_LAT
            dx = (lng2 - lng1) * self._m_per_deg_lng
            seg = math.hypot(dx, dy)
            if seg == 0:
                continue
            n = max(1, int(math.ceil(seg / step_m)))
            for i in range(n):
                t = (i + 0.5) / n
                cell = self.cell_for_point(lat1 + t * (lat2 - lat1), lng1 + t * (lng2 - lng1)) or "OUTSIDE_GRID"
                if cell not in lengths:
                    lengths[cell] = 0.0
                    order.append(cell)
                lengths[cell] += seg / n
            total += seg
        if total == 0:
            return []
        return [
            {"cell_id": c, "length_m": round(lengths[c], 1), "share": round(lengths[c] / total, 4)}
            for c in order
        ]

    def neighbour_index(self) -> Dict[str, List[str]]:
        return {cid: self.neighbours(cid) for cid in self.all_cell_ids()}


def grid_from_dict(d: Dict[str, float]) -> Grid:
    return Grid(GridSpec(**{k: float(v) for k, v in d.items()}))
