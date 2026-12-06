import numpy as np
import pandas as pd
import pytest

from ml.src.config import TIME_BANDS
from ml.src.features import (
    FEATURE_NAMES,
    InsufficientLabelSpread,
    apply_thresholds,
    build_panel,
    build_rows,
    fit_thresholds,
    month_range,
)

MONTHS = month_range("2023-01", "2024-12")
CELLS = ["A", "B"]


def _counts(rows):
    df = pd.DataFrame(rows, columns=["cell_id", "band", "month", "n_reports"])
    for c in ("n_verified", "n_verified_known", "severity_sum", "severity_n"):
        df[c] = 0
    return df


def test_features_never_see_the_future():
    base = _counts([("A", "EVENING", m, 1) for m in MONTHS[:15]])
    t = 13  # origin 2024-02
    r1 = build_rows(build_panel(base, CELLS, MONTHS), "complete", origins=[t])
    # add many incidents AFTER the origin month only
    future = pd.concat([base, _counts([("A", "EVENING", m, 50) for m in MONTHS[t + 1:]])])
    r2 = build_rows(build_panel(future, CELLS, MONTHS), "complete", origins=[t])
    pd.testing.assert_frame_equal(r1[list(FEATURE_NAMES)], r2[list(FEATURE_NAMES)])
    # ...but the label (next 3 months) does change
    a1 = r1[(r1.cell_id == "A") & (r1.band == "EVENING")]["future_count"].item()
    a2 = r2[(r2.cell_id == "A") & (r2.band == "EVENING")]["future_count"].item()
    assert a2 == a1 + 150


def test_window_sums():
    c = _counts([("A", "NIGHT", m, 1) for m in MONTHS])
    rows = build_rows(build_panel(c, CELLS, MONTHS), "complete", origins=[20])
    r = rows[(rows.cell_id == "A") & (rows.band == "NIGHT")].iloc[0]
    assert r.reports_band_3m == 3 and r.reports_band_12m == 12 and r.months_with_reports_band_12m == 12
    assert r.future_count == 3
    assert np.isnan(r.verified_share_12m) and np.isnan(r.mean_severity_12m)  # unknown stays NaN


def test_community_coverage_requires_nearby_reports():
    c = _counts([("A", "EVENING", MONTHS[10], 5)])
    rows = build_rows(build_panel(c, CELLS, MONTHS, neighbours={"A": ["B"], "B": ["A"]}), "community", origins=[12])
    assert rows[rows.cell_id == "A"]["covered"].all()
    assert rows[rows.cell_id == "B"]["covered"].all()      # neighbour of an active cell
    rows2 = build_rows(build_panel(c, CELLS, MONTHS, neighbours={"A": [], "B": []}), "community", origins=[12])
    assert not rows2[rows2.cell_id == "B"]["covered"].any()  # no reports nearby -> not covered (UNKNOWN later)


def test_suppressed_month_makes_row_uncovered_and_label_unknown():
    c = _counts([("A", "EVENING", m, 1) for m in MONTHS])
    supp = pd.DataFrame({"cell_id": ["A"], "band": ["EVENING"], "month": [MONTHS[14]]})
    rows = build_rows(build_panel(c, CELLS, MONTHS, suppressed_keys=supp), "complete", origins=[12, 20])
    a = rows[(rows.cell_id == "A") & (rows.band == "EVENING")].set_index("origin_idx")
    assert np.isnan(a.loc[12, "future_count"])   # label window contains the suppressed month
    assert not a.loc[20, "covered"]              # feature window contains it


def test_thresholds_and_labels():
    th = fit_thresholds(pd.Series([0] * 60 + [1] * 25 + [3] * 15))
    assert th.low_max == 0 and th.high_min >= 2
    labs = apply_thresholds(pd.Series([0, 1, 5, np.nan]), th)
    assert list(labs[:3]) == ["LOW_RISK", "MODERATE_RISK", "HIGH_RISK"] and pd.isna(labs.iloc[3])


def test_all_zero_labels_are_insufficient():
    with pytest.raises(InsufficientLabelSpread):
        fit_thresholds(pd.Series([0] * 100))
