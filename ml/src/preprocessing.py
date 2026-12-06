"""Load, validate and clean incident data, then aggregate to cell x band x month counts.

Two input shapes are supported:

1. POINTS CSV (one row per incident, compatible with the backend ``incident_reports``
   table plus provenance columns). Required: latitude, longitude, category and a
   time column (default ``occurred_at``). Optional: id, severity (1-5),
   is_verified, source_type, source_name, location_precision_m.

2. AGGREGATES CSV (counts already grouped by area, e.g. from the police):
   Required: cell_id, period (YYYY-MM), time_band, count.
   Optional: crime_head, suppressed, source_name.
   Aggregates are NEVER converted into points. Suppressed counts become unknown
   (not covered), never zero.

Nothing here invents, imputes or moves incidents.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from ml.src.config import (
    CATEGORIES,
    MAX_LOCATION_PRECISION_FRACTION,
    SOURCE_TYPES,
)
from ml.src.grid import Grid
from ml.src.time_bands import bands_for_series, normalize_band, to_local

POINT_REQUIRED = ("latitude", "longitude", "category")
AGG_REQUIRED = ("cell_id", "period", "time_band", "count")

_CATEGORY_ALIASES = {
    "eve_teasing": "harassment",
    "eve teasing": "harassment",
    "sexual_harassment": "harassment",
    "stalking": "harassment",
    "dark_area": "poor_lighting",
    "no_lighting": "poor_lighting",
    "lonely_road": "isolated_road",
    "isolated": "isolated_road",
    "suspicious": "suspicious_activity",
    "crowd": "unsafe_crowd",
}

_TRUE = {"true", "t", "1", "yes", "y"}
_FALSE = {"false", "f", "0", "no", "n"}


class DataValidationError(ValueError):
    """Input data cannot be used as-is (missing columns, mixed provenance, ...)."""


@dataclass
class CleaningReport:
    input_rows: int = 0
    output_rows: int = 0
    dropped: Dict[str, int] = field(default_factory=dict)
    notes: List[str] = field(default_factory=list)

    def drop(self, reason: str, n: int) -> None:
        if n:
            self.dropped[reason] = self.dropped.get(reason, 0) + int(n)

    def as_dict(self) -> Dict:
        return {
            "input_rows": self.input_rows,
            "output_rows": self.output_rows,
            "dropped": dict(self.dropped),
            "notes": list(self.notes),
        }


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _to_bool(series: pd.Series) -> pd.Series:
    def conv(v):
        if isinstance(v, (bool, np.bool_)):
            return bool(v)
        if v is None or (isinstance(v, float) and np.isnan(v)):
            return np.nan
        s = str(v).strip().lower()
        if s in _TRUE:
            return True
        if s in _FALSE:
            return False
        return np.nan

    return series.map(conv)


def _normalize_category(v: object) -> Optional[str]:
    if not isinstance(v, str) or not v.strip():
        return None
    s = v.strip().lower().replace("-", "_")
    s = _CATEGORY_ALIASES.get(s, s)
    return s if s in CATEGORIES else "other"


def resolve_provenance(source_types: pd.Series) -> Tuple[bool, List[str]]:
    """Returns (is_synthetic, distinct source types). Mixing synthetic + genuine is refused."""
    kinds = sorted(set(str(s) for s in source_types.dropna().unique()))
    unknown = [k for k in kinds if k not in SOURCE_TYPES]
    if unknown:
        raise DataValidationError(f"Unknown source_type values: {unknown}. Allowed: {list(SOURCE_TYPES)}")
    has_syn = "synthetic_test" in kinds
    has_real = any(k != "synthetic_test" for k in kinds)
    if has_syn and has_real:
        raise DataValidationError(
            "Synthetic test rows are mixed with genuine rows. Train on one kind only."
        )
    return has_syn, kinds


# ---------------------------------------------------------------------------
# POINTS
# ---------------------------------------------------------------------------
def clean_points(
    raw: pd.DataFrame,
    grid: Grid,
    time_column: str = "occurred_at",
    default_source_type: Optional[str] = None,
) -> Tuple[pd.DataFrame, CleaningReport, bool]:
    """Validate and clean point incidents.

    Returns (clean_df, report, is_synthetic). ``clean_df`` columns:
    id, lat, lng, ts_local, month, band, cell_id, category, severity, is_verified, source_type.
    """
    rep = CleaningReport(input_rows=len(raw))
    missing = [c for c in POINT_REQUIRED + (time_column,) if c not in raw.columns]
    if missing:
        raise DataValidationError(f"Missing required columns: {missing}")

    df = raw.copy()
    if time_column != "occurred_at":
        rep.notes.append(
            f"Time column '{time_column}' used instead of occurred_at. If this is the time a "
            "report was FILED rather than when the incident happened, time bands may be shifted."
        )

    if "source_type" not in df.columns:
        if default_source_type is None:
            raise DataValidationError(
                "No source_type column. Pass --source-type (community | official_record | synthetic_test)."
            )
        df["source_type"] = default_source_type
    is_synthetic, kinds = resolve_provenance(df["source_type"])
    rep.notes.append(f"source_type values: {kinds}")

    if "id" not in df.columns:
        df["id"] = np.arange(len(df)).astype(str)

    # numeric coordinates
    df["lat"] = pd.to_numeric(df["latitude"], errors="coerce")
    df["lng"] = pd.to_numeric(df["longitude"], errors="coerce")
    bad_coord = df["lat"].isna() | df["lng"].isna() | ~df["lat"].between(-90, 90) | ~df["lng"].between(-180, 180)
    rep.drop("invalid_coordinates", bad_coord.sum())
    df = df[~bad_coord]

    # timestamps
    df["ts_local"] = to_local(df[time_column])
    bad_ts = df["ts_local"].isna()
    rep.drop("missing_or_invalid_timestamp", bad_ts.sum())
    df = df[~bad_ts]
    now_local = pd.Timestamp.now(tz=df["ts_local"].dt.tz) if len(df) else None
    if now_local is not None:
        future = df["ts_local"] > now_local
        rep.drop("timestamp_in_future", future.sum())
        df = df[~future]

    # location precision (never snap imprecise points into a cell)
    if "location_precision_m" in df.columns:
        prec = pd.to_numeric(df["location_precision_m"], errors="coerce")
        too_coarse = prec > grid.spec.cell_size_m * MAX_LOCATION_PRECISION_FRACTION
        rep.drop("location_too_imprecise_for_cell", too_coarse.sum())
        df = df[~too_coarse]
    else:
        rep.notes.append("No location_precision_m column: precision could not be checked.")

    # grid assignment
    df["cell_id"] = grid.cells_for_points(df["lat"].tolist(), df["lng"].tolist())
    outside = df["cell_id"].isna()
    rep.drop("outside_grid", outside.sum())
    df = df[~outside]

    # category
    df["category"] = df["category"].map(_normalize_category)
    no_cat = df["category"].isna()
    rep.drop("missing_category", no_cat.sum())
    df = df[~no_cat]

    # severity (1..5); invalid -> NaN (kept, never guessed)
    if "severity" in df.columns:
        sev = pd.to_numeric(df["severity"], errors="coerce")
        invalid = sev.notna() & ~sev.between(1, 5)
        if invalid.any():
            rep.notes.append(f"{int(invalid.sum())} severity values outside 1-5 set to missing.")
        df["severity"] = sev.where(~invalid)
    else:
        df["severity"] = np.nan

    df["is_verified"] = _to_bool(df["is_verified"]) if "is_verified" in df.columns else np.nan

    # duplicates: exact id, then same place (~11 m) + same 10-minute window + same category
    dup_id = df.duplicated(subset=["id"], keep="first")
    rep.drop("duplicate_id", dup_id.sum())
    df = df[~dup_id]
    key = pd.DataFrame(
        {
            "la": df["lat"].round(4),
            "ln": df["lng"].round(4),
            "t": df["ts_local"].dt.floor("10min"),
            "c": df["category"],
        },
        index=df.index,
    )
    dup_near = key.duplicated(keep="first")
    rep.drop("duplicate_same_place_time_category", dup_near.sum())
    df = df[~dup_near]

    df["month"] = df["ts_local"].dt.strftime("%Y-%m")
    df["band"] = bands_for_series(df["ts_local"])

    out = df[
        ["id", "lat", "lng", "ts_local", "month", "band", "cell_id", "category", "severity", "is_verified", "source_type"]
    ].reset_index(drop=True)
    rep.output_rows = len(out)
    return out, rep, is_synthetic


def aggregate_points(clean: pd.DataFrame) -> pd.DataFrame:
    """cell x band x month counts from cleaned points.

    Columns: cell_id, band, month, n_reports, n_verified, n_verified_known, severity_sum, severity_n
    """
    if clean.empty:
        return pd.DataFrame(
            columns=["cell_id", "band", "month", "n_reports", "n_verified", "n_verified_known", "severity_sum", "severity_n"]
        )
    g = clean.assign(
        _ver=(clean["is_verified"] == True).astype(int),  # noqa: E712
        _ver_known=clean["is_verified"].notna().astype(int),
        _sev=clean["severity"].fillna(0.0),
        _sev_n=clean["severity"].notna().astype(int),
    ).groupby(["cell_id", "band", "month"], as_index=False)
    out = g.agg(
        n_reports=("id", "size"),
        n_verified=("_ver", "sum"),
        n_verified_known=("_ver_known", "sum"),
        severity_sum=("_sev", "sum"),
        severity_n=("_sev_n", "sum"),
    )
    return out


# ---------------------------------------------------------------------------
# AGGREGATES
# ---------------------------------------------------------------------------
def load_aggregates(raw: pd.DataFrame, grid: Optional[Grid] = None) -> Tuple[pd.DataFrame, pd.DataFrame, CleaningReport, bool]:
    """Validate an aggregate-count table.

    Returns (counts, suppressed_keys, report, is_synthetic):
      counts: cell_id, band, month, n_reports (+ NaN severity/verified columns)
      suppressed_keys: cell_id, band, month rows whose count is unknown
    If ``grid`` is given, cell ids must be grid ids; otherwise any non-empty id
    (e.g. ward 'W023') is accepted and neighbour features are unavailable.
    """
    rep = CleaningReport(input_rows=len(raw))
    missing = [c for c in AGG_REQUIRED if c not in raw.columns]
    if missing:
        raise DataValidationError(f"Missing required columns: {missing}")
    df = raw.copy()
    if "source_type" not in df.columns:
        df["source_type"] = "official_record"
    is_synthetic, kinds = resolve_provenance(df["source_type"])
    rep.notes.append(f"source_type values: {kinds}")

    df["cell_id"] = df["cell_id"].astype(str).str.strip()
    bad_cell = df["cell_id"].eq("") | df["cell_id"].eq("nan")
    if grid is not None:
        bad_cell |= ~df["cell_id"].map(grid.is_valid_id)
    rep.drop("invalid_cell_id", bad_cell.sum())
    df = df[~bad_cell]

    df["band"] = df["time_band"].map(normalize_band)
    bad_band = df["band"].isna()
    rep.drop("invalid_time_band", bad_band.sum())
    df = df[~bad_band]

    per = pd.to_datetime(df["period"].astype(str), format="%Y-%m", errors="coerce")
    bad_per = per.isna()
    rep.drop("invalid_period", bad_per.sum())
    df = df[~bad_per]
    df["month"] = per[~bad_per].dt.strftime("%Y-%m")

    supp = _to_bool(df["suppressed"]).fillna(False).astype(bool) if "suppressed" in df.columns else pd.Series(False, index=df.index)
    cnt = pd.to_numeric(df["count"], errors="coerce")
    bad_cnt = (~supp) & (cnt.isna() | (cnt < 0))
    rep.drop("invalid_count", bad_cnt.sum())
    keep = ~bad_cnt
    df, cnt, supp = df[keep], cnt[keep], supp[keep]

    suppressed_keys = df.loc[supp, ["cell_id", "band", "month"]].drop_duplicates().reset_index(drop=True)
    if len(suppressed_keys):
        rep.notes.append(f"{len(suppressed_keys)} cell-band-month keys suppressed -> treated as UNKNOWN, not zero.")

    ok = df[~supp].assign(n_reports=cnt[~supp].astype(int))
    counts = ok.groupby(["cell_id", "band", "month"], as_index=False)["n_reports"].sum()
    # A key with any suppressed crime head has an unknown total.
    if len(suppressed_keys):
        m = counts.merge(suppressed_keys.assign(_s=1), on=["cell_id", "band", "month"], how="left")
        counts = m[m["_s"].isna()].drop(columns="_s")
    counts["n_verified"] = np.nan
    counts["n_verified_known"] = 0
    counts["severity_sum"] = 0.0
    counts["severity_n"] = 0
    rep.output_rows = len(counts)
    return counts.reset_index(drop=True), suppressed_keys, rep, is_synthetic
