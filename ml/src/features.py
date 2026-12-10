"""Leak-free features and labels for (cell, time band, origin month) rows.

For an origin month t:
  * features use ONLY months t-11 .. t (trailing windows ending at t);
  * the label uses ONLY months t+1 .. t+3 (the next LABEL_HORIZON_MONTHS).
So no feature ever sees the period it is trying to predict.

Coverage decides which rows exist at all. Rows that are not covered are never
trained on and are predicted as UNKNOWN.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

from ml.src.config import (
    COVERAGE_MODES,
    HIGH_QUANTILE,
    LABEL_HORIZON_MONTHS,
    LONG_WINDOW_MONTHS,
    LOW_QUANTILE,
    MIN_NEIGHBOURHOOD_REPORTS,
    RISK_CLASSES,
    SHORT_WINDOW_MONTHS,
    TIME_BANDS,
)

FEATURE_NAMES: Tuple[str, ...] = (
    "band_morning",
    "band_afternoon",
    "band_evening",
    "band_night",
    "reports_band_3m",
    "reports_band_12m",
    "reports_cell_all_bands_12m",
    "reports_neighbours_band_12m",
    "months_with_reports_band_12m",
    "verified_share_12m",
    "mean_severity_12m",
)

FEATURE_DOCS: Dict[str, Dict[str, str]] = {
    "band_morning": {"type": "int 0/1", "unit": "-", "desc": "1 if time band is MORNING (06-12)"},
    "band_afternoon": {"type": "int 0/1", "unit": "-", "desc": "1 if time band is AFTERNOON (12-18)"},
    "band_evening": {"type": "int 0/1", "unit": "-", "desc": "1 if time band is EVENING (18-24)"},
    "band_night": {"type": "int 0/1", "unit": "-", "desc": "1 if time band is NIGHT (00-06)"},
    "reports_band_3m": {"type": "float >=0", "unit": "reports", "desc": "Reports in this cell and band, last 3 months"},
    "reports_band_12m": {"type": "float >=0", "unit": "reports", "desc": "Reports in this cell and band, last 12 months"},
    "reports_cell_all_bands_12m": {"type": "float >=0", "unit": "reports", "desc": "Reports in this cell, all bands, last 12 months"},
    "reports_neighbours_band_12m": {"type": "float >=0 or NaN", "unit": "reports", "desc": "Reports in the 8 surrounding cells, same band, last 12 months (NaN when cells have no neighbour map, e.g. wards)"},
    "months_with_reports_band_12m": {"type": "float 0-12", "unit": "months", "desc": "Months in the last 12 with at least one report in this cell and band"},
    "verified_share_12m": {"type": "float 0-1 or NaN", "unit": "share", "desc": "Share of last-12-month reports (cell, band) that are verified; NaN when unknown"},
    "mean_severity_12m": {"type": "float 1-5 or NaN", "unit": "severity", "desc": "Mean severity of last-12-month reports (cell, band); NaN when none have severity"},
}


@dataclass
class Panel:
    """Dense (cell x band x month) arrays built from aggregated counts."""

    cells: List[str]
    months: List[str]
    n_reports: np.ndarray        # [C, B, M]
    n_verified: np.ndarray       # [C, B, M] (NaN-free; 0 where unknown)
    n_verified_known: np.ndarray
    severity_sum: np.ndarray
    severity_n: np.ndarray
    known: np.ndarray            # [C, B, M] bool, False where the count is suppressed/unknown
    neighbour_idx: Optional[List[List[int]]]  # per cell, indices of neighbour cells (None for wards)


def month_range(first: str, last: str) -> List[str]:
    return [p.strftime("%Y-%m") for p in pd.period_range(first, last, freq="M")]


def build_panel(
    counts: pd.DataFrame,
    cells: Sequence[str],
    months: Sequence[str],
    neighbours: Optional[Dict[str, List[str]]] = None,
    suppressed_keys: Optional[pd.DataFrame] = None,
) -> Panel:
    cells = list(cells)
    months = list(months)
    ci = {c: i for i, c in enumerate(cells)}
    bi = {b: i for i, b in enumerate(TIME_BANDS)}
    mi = {m: i for i, m in enumerate(months)}
    shape = (len(cells), len(TIME_BANDS), len(months))
    arrs = {k: np.zeros(shape, dtype=float) for k in ("n_reports", "n_verified", "n_verified_known", "severity_sum", "severity_n")}

    c = counts[counts["cell_id"].isin(ci) & counts["month"].isin(mi)]
    idx = (c["cell_id"].map(ci).to_numpy(), c["band"].map(bi).to_numpy(), c["month"].map(mi).to_numpy())
    for k in arrs:
        vals = pd.to_numeric(c[k], errors="coerce").fillna(0.0).to_numpy() if k in c.columns else 0.0
        np.add.at(arrs[k], idx, vals)

    known = np.ones(shape, dtype=bool)
    if suppressed_keys is not None and len(suppressed_keys):
        s = suppressed_keys[suppressed_keys["cell_id"].isin(ci) & suppressed_keys["month"].isin(mi)]
        known[s["cell_id"].map(ci).to_numpy(), s["band"].map(bi).to_numpy(), s["month"].map(mi).to_numpy()] = False

    nb = None
    if neighbours is not None:
        nb = [[ci[n] for n in neighbours.get(cell, []) if n in ci] for cell in cells]
    return Panel(cells, months, arrs["n_reports"], arrs["n_verified"], arrs["n_verified_known"], arrs["severity_sum"], arrs["severity_n"], known, nb)


def _window_sum(cum: np.ndarray, t: int, length: int) -> np.ndarray:
    """Sum over months t-length+1 .. t using a cumulative array padded with a leading zero."""
    return cum[..., t + 1] - cum[..., t + 1 - length]


def _cum(a: np.ndarray) -> np.ndarray:
    return np.concatenate([np.zeros(a.shape[:-1] + (1,)), np.cumsum(a, axis=-1)], axis=-1)


def build_rows(
    panel: Panel,
    coverage_mode: str,
    covered_cells: Optional[Sequence[str]] = None,
    origins: Optional[Sequence[int]] = None,
    with_labels: bool = True,
) -> pd.DataFrame:
    """One row per (cell, band, origin month) with features, coverage flag and (optionally) label."""
    if coverage_mode not in COVERAGE_MODES:
        raise ValueError(f"coverage_mode must be one of {COVERAGE_MODES}")
    C, B, M = panel.n_reports.shape
    L, S, H = LONG_WINDOW_MONTHS, SHORT_WINDOW_MONTHS, LABEL_HORIZON_MONTHS
    if origins is None:
        last = M - 1 - (H if with_labels else 0)
        origins = list(range(L - 1, last + 1))

    cum_r = _cum(panel.n_reports)
    cum_v = _cum(panel.n_verified)
    cum_vk = _cum(panel.n_verified_known)
    cum_ss = _cum(panel.severity_sum)
    cum_sn = _cum(panel.severity_n)
    cum_any = _cum((panel.n_reports > 0).astype(float))
    cum_unknown = _cum((~panel.known).astype(float))
    cell_all = panel.n_reports.sum(axis=1)                 # [C, M]
    cum_cell_all = _cum(cell_all)

    covered_set = set(covered_cells) if covered_cells is not None else None
    cell_covered = np.array([covered_set is None or c in covered_set for c in panel.cells])

    frames = []
    for t in origins:
        if t < L - 1 or t >= M:
            continue
        r12 = _window_sum(cum_r, t, L)                     # [C, B]
        r3 = _window_sum(cum_r, t, S)
        v12 = _window_sum(cum_v, t, L)
        vk12 = _window_sum(cum_vk, t, L)
        ss12 = _window_sum(cum_ss, t, L)
        sn12 = _window_sum(cum_sn, t, L)
        any12 = _window_sum(cum_any, t, L)
        unk12 = _window_sum(cum_unknown, t, L)
        all12 = _window_sum(cum_cell_all, t, L)            # [C]

        if panel.neighbour_idx is not None:
            nb12 = np.array([r12[n].sum(axis=0) if n else np.zeros(B) for n in panel.neighbour_idx])
            hood = np.array([all12[[i] + n].sum() for i, n in enumerate(panel.neighbour_idx)])
        else:
            nb12 = np.full((C, B), np.nan)
            hood = all12

        # coverage at origin t
        if coverage_mode == "complete":
            cov = np.repeat(cell_covered[:, None], B, axis=1) & (unk12 == 0)
        else:  # community
            cov = np.repeat((cell_covered & (hood >= MIN_NEIGHBOURHOOD_REPORTS))[:, None], B, axis=1) & (unk12 == 0)

        future = np.full((C, B), np.nan)
        if with_labels and t + H < M:
            future = cum_r[..., t + 1 + H] - cum_r[..., t + 1]
            unk_future = cum_unknown[..., t + 1 + H] - cum_unknown[..., t + 1]
            future = np.where(unk_future > 0, np.nan, future)

        with np.errstate(invalid="ignore", divide="ignore"):
            ver_share = np.where(vk12 > 0, v12 / np.maximum(vk12, 1), np.nan)
            mean_sev = np.where(sn12 > 0, ss12 / np.maximum(sn12, 1), np.nan)

        cc, bb = np.meshgrid(np.arange(C), np.arange(B), indexing="ij")
        cc, bb = cc.ravel(), bb.ravel()
        df = pd.DataFrame(
            {
                "cell_id": np.array(panel.cells)[cc],
                "band": np.array(TIME_BANDS)[bb],
                "origin_month": panel.months[t],
                "band_morning": (bb == 0).astype(int),
                "band_afternoon": (bb == 1).astype(int),
                "band_evening": (bb == 2).astype(int),
                "band_night": (bb == 3).astype(int),
                "reports_band_3m": r3.ravel(),
                "reports_band_12m": r12.ravel(),
                "reports_cell_all_bands_12m": all12[cc],
                "reports_neighbours_band_12m": nb12.ravel(),
                "months_with_reports_band_12m": any12.ravel(),
                "verified_share_12m": ver_share.ravel(),
                "mean_severity_12m": mean_sev.ravel(),
                "covered": cov.ravel(),
                "future_count": future.ravel(),
                "origin_idx": t,
            }
        )
        frames.append(df)
    if not frames:
        return pd.DataFrame(columns=["cell_id", "band", "origin_month", *FEATURE_NAMES, "covered", "future_count", "origin_idx"])
    return pd.concat(frames, ignore_index=True)


# ---------------------------------------------------------------------------
# labels
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class LabelThresholds:
    low_max: int     # future_count <= low_max -> LOW_RISK
    high_min: int    # future_count >= high_min -> HIGH_RISK, otherwise MODERATE_RISK

    def as_dict(self) -> Dict[str, int]:
        return {"low_max": self.low_max, "high_min": self.high_min}


class InsufficientLabelSpread(ValueError):
    """Training labels cannot be split into three meaningful classes."""


def fit_thresholds(train_future_counts: pd.Series) -> LabelThresholds:
    """Quantile thresholds fitted on TRAINING rows only."""
    y = pd.to_numeric(train_future_counts, errors="coerce").dropna()
    if y.empty:
        raise InsufficientLabelSpread("No training labels.")
    low_max = int(np.floor(y.quantile(LOW_QUANTILE)))
    high_min = int(np.ceil(y.quantile(HIGH_QUANTILE)))
    if high_min <= low_max + 1:
        high_min = low_max + 2
    if (y >= high_min).sum() == 0 or ((y > low_max) & (y < high_min)).sum() == 0:
        raise InsufficientLabelSpread(
            f"Future counts too concentrated (low_max={low_max}, high_min={high_min}, max={y.max()})."
        )
    return LabelThresholds(low_max=low_max, high_min=high_min)


def apply_thresholds(counts: pd.Series, th: LabelThresholds) -> pd.Series:
    c = pd.to_numeric(counts, errors="coerce")
    out = pd.Series(RISK_CLASSES[1], index=c.index, dtype="object")
    out[c <= th.low_max] = RISK_CLASSES[0]
    out[c >= th.high_min] = RISK_CLASSES[2]
    out[c.isna()] = np.nan
    return out


# ---------------------------------------------------------------------------
# feature store <-> plain dict (artifact format, contract v1.1)
# ---------------------------------------------------------------------------
def store_to_dict(store: pd.DataFrame) -> Dict[Tuple[str, str], Dict[str, object]]:
    """{(cell_id, band): {<11 features>: float (NaN allowed), "covered": bool}}.

    A plain dict keeps the artifact readable by the backend without pandas
    (contract v1.1, Section 5). Feature values are Python floats; NaN means unknown.
    """
    out: Dict[Tuple[str, str], Dict[str, object]] = {}
    for rec in store.to_dict("records"):
        row: Dict[str, object] = {f: float(rec[f]) for f in FEATURE_NAMES}
        row["covered"] = bool(rec["covered"])
        out[(str(rec["cell_id"]), str(rec["band"]))] = row
    return out


def store_from_dict(store: object) -> pd.DataFrame:
    """Inverse of store_to_dict. Also accepts a DataFrame (artifacts written before v1.1)."""
    if isinstance(store, pd.DataFrame):
        return store[["cell_id", "band", "covered", *FEATURE_NAMES]].reset_index(drop=True)
    if not isinstance(store, dict):
        raise TypeError("feature_store must be a dict (v1.1) or a DataFrame (v1.0).")
    recs = []
    for key, row in store.items():
        if not (isinstance(key, tuple) and len(key) == 2) or not isinstance(row, dict):
            raise TypeError("feature_store keys must be (cell_id, band) tuples with dict values.")
        missing = [f for f in FEATURE_NAMES if f not in row] + ([] if "covered" in row else ["covered"])
        if missing:
            raise TypeError(f"feature_store row {key} missing {missing}")
        rec = {"cell_id": str(key[0]), "band": str(key[1]), "covered": bool(row["covered"])}
        rec.update({f: float(row[f]) for f in FEATURE_NAMES})
        recs.append(rec)
    return pd.DataFrame.from_records(recs, columns=["cell_id", "band", "covered", *FEATURE_NAMES])
