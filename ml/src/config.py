"""Central configuration for the grid_cell_time_band_v1 model.

Every value here is a project choice, not a fact about Coimbatore. Labels, cell size
and model path were agreed with the backend on 2026-12-06 (docs/ml/ML_CONTRACT.md v1.0).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, Tuple

CONTRACT_NAME = "grid_cell_time_band_v1"
LOCAL_TIMEZONE = "Asia/Kolkata"

# ---------------------------------------------------------------------------
# Time bands (local time, start hour inclusive, end hour exclusive)
# ---------------------------------------------------------------------------
TIME_BANDS: Tuple[str, ...] = ("MORNING", "AFTERNOON", "EVENING", "NIGHT")
TIME_BAND_HOURS: Dict[str, Tuple[int, int]] = {
    "MORNING": (6, 12),
    "AFTERNOON": (12, 18),
    "EVENING": (18, 24),
    "NIGHT": (0, 6),
}

# ---------------------------------------------------------------------------
# Risk labels. Model classes are a 3-level subset of the backend's
# VALID_RISK_CLASS_LABELS. "MEDIUM" == MODERATE_RISK; ELEVATED_RISK is retired.  (agreed v1.0)
# ---------------------------------------------------------------------------
UNKNOWN = "UNKNOWN"
RISK_CLASSES: Tuple[str, ...] = ("LOW_RISK", "MODERATE_RISK", "HIGH_RISK")

# ---------------------------------------------------------------------------
# Grid. Bounding box is an APPROXIMATE project box around Coimbatore city.
# It is configuration, not data: still to be checked against the CCMC ward boundaries.
# Cell size 500 m agreed in contract v1.0.
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class GridSpec:
    min_lat: float = 10.90
    min_lng: float = 76.88
    max_lat: float = 11.10
    max_lng: float = 77.08
    cell_size_m: float = 500.0

    def as_dict(self) -> Dict[str, float]:
        return {
            "min_lat": self.min_lat,
            "min_lng": self.min_lng,
            "max_lat": self.max_lat,
            "max_lng": self.max_lng,
            "cell_size_m": self.cell_size_m,
        }


DEFAULT_GRID = GridSpec()

# ---------------------------------------------------------------------------
# Features / labels
# ---------------------------------------------------------------------------
SHORT_WINDOW_MONTHS = 3      # trailing window for recent activity
LONG_WINDOW_MONTHS = 12      # trailing window for history
LABEL_HORIZON_MONTHS = 3     # label = incidents in the NEXT 3 months (cell, band)

# Label thresholds are fitted on TRAINING rows only (quantiles of future counts).
LOW_QUANTILE = 0.50
HIGH_QUANTILE = 0.85

# Coverage rules: a (cell, band, month) row is only used / predicted when the data
# source actually covers that place. Otherwise the answer is UNKNOWN.
#  - "complete": official records covering the whole region (zero is meaningful)
#  - "community": crowd reports; a cell counts as covered only if its 3x3
#    neighbourhood had >= MIN_NEIGHBOURHOOD_REPORTS reports in the long window.
COVERAGE_MODES = ("complete", "community")
MIN_NEIGHBOURHOOD_REPORTS = 3

# ---------------------------------------------------------------------------
# Data-sufficiency gate. If any check fails, training stops, no model is saved,
# and the report says INSUFFICIENT_DATA.
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class SufficiencyRules:
    min_months_of_data: int = 24
    min_train_rows: int = 300
    min_test_rows: int = 100
    min_rows_per_class_train: int = 30
    min_rows_per_class_test: int = 10


DEFAULT_SUFFICIENCY = SufficiencyRules()

# Split: the final TEST_MONTHS label-origin months are held out, after a gap of
# LABEL_HORIZON_MONTHS so training labels never overlap test months.
TEST_MONTHS = 6
CV_SPLITS = 4
RANDOM_STATE = 42

# Hyper-parameter grid for CART (kept small and shallow for interpretability).
PARAM_GRID: Dict[str, Tuple] = {
    "max_depth": (2, 3, 4, 5, 6),
    "min_samples_leaf": (10, 25, 50),
}

# Location precision: points whose stated precision is coarser than half a cell
# cannot be placed in a cell reliably and are excluded (never snapped).
MAX_LOCATION_PRECISION_FRACTION = 0.5

# Category mapping to the six frontend categories.
CATEGORIES: Tuple[str, ...] = (
    "harassment",
    "poor_lighting",
    "isolated_road",
    "suspicious_activity",
    "unsafe_crowd",
    "other",
)

SOURCE_TYPES: Tuple[str, ...] = ("community", "official_record", "synthetic_test")

DEFAULT_ARTIFACT_NAME = "cell_risk_model.joblib"   # agreed v1.0; env ML_CELL_MODEL_PATH (separate from route-level ML_MODEL_PATH)
