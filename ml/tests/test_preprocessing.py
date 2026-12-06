import pandas as pd
import pytest

from ml.src.preprocessing import DataValidationError, aggregate_points, clean_points, load_aggregates


def _pts(**over):
    base = {
        "id": ["a", "b", "c"],
        "latitude": [11.01, 11.02, 11.03],
        "longitude": [76.96, 76.97, 76.98],
        "occurred_at": ["2024-03-01T19:00:00+05:30", "2024-03-02T08:00:00+05:30", "2024-03-03T02:00:00+05:30"],
        "category": ["harassment", "eve teasing", "something_new"],
        "severity": [3, 9, None],
        "is_verified": ["true", "no", None],
        "source_type": ["community"] * 3,
    }
    base.update(over)
    return pd.DataFrame(base)


def test_cleaning_drops_bad_rows_and_reports_them(synthetic_points, small_grid):
    clean, rep, is_syn = clean_points(synthetic_points, small_grid)
    d = rep.as_dict()["dropped"]
    for reason in ("invalid_coordinates", "missing_or_invalid_timestamp", "outside_grid",
                   "location_too_imprecise_for_cell", "duplicate_id"):
        assert d.get(reason, 0) >= 1, reason
    assert is_syn is True
    assert clean["cell_id"].map(small_grid.is_valid_id).all()
    assert set(clean["band"]) <= {"MORNING", "AFTERNOON", "EVENING", "NIGHT"}


def test_category_alias_and_unknown_category(small_grid):
    clean, _, _ = clean_points(_pts(), small_grid)
    assert list(clean["category"]) == ["harassment", "harassment", "other"]


def test_invalid_severity_becomes_missing_not_guessed(small_grid):
    clean, rep, _ = clean_points(_pts(), small_grid)
    assert clean["severity"].isna().sum() == 2
    assert any("severity" in n for n in rep.notes)


def test_bands_assigned_in_local_time(small_grid):
    clean, _, _ = clean_points(_pts(), small_grid)
    assert list(clean["band"]) == ["EVENING", "MORNING", "NIGHT"]


def test_near_duplicates_removed(small_grid):
    df = _pts(id=["a", "b", "c"], latitude=[11.01, 11.01, 11.03], longitude=[76.96, 76.96, 76.98],
              occurred_at=["2024-03-01T19:00:00+05:30", "2024-03-01T19:04:00+05:30", "2024-03-03T02:00:00+05:30"],
              category=["harassment", "harassment", "other"])
    clean, rep, _ = clean_points(df, small_grid)
    assert len(clean) == 2 and rep.dropped["duplicate_same_place_time_category"] == 1


def test_mixing_synthetic_and_real_is_refused(small_grid):
    with pytest.raises(DataValidationError):
        clean_points(_pts(source_type=["community", "synthetic_test", "community"]), small_grid)


def test_missing_columns_and_missing_source_type(small_grid):
    with pytest.raises(DataValidationError):
        clean_points(pd.DataFrame({"latitude": [1]}), small_grid)
    with pytest.raises(DataValidationError):
        clean_points(_pts().drop(columns=["source_type"]), small_grid)


def test_aggregate_counts(small_grid):
    clean, _, _ = clean_points(_pts(), small_grid)
    agg = aggregate_points(clean)
    assert agg["n_reports"].sum() == 3
    assert agg["n_verified"].sum() == 1 and agg["n_verified_known"].sum() == 2


def test_aggregates_suppressed_counts_are_unknown_not_zero():
    raw = pd.DataFrame({
        "cell_id": ["W001", "W001", "W002", "W002"],
        "period": ["2024-01", "2024-01", "2024-01", "2024-02"],
        "time_band": ["evening", "evening", "night", "night"],
        "crime_head": ["snatching", "harassment", "snatching", "snatching"],
        "count": [2, None, 0, 3],
        "suppressed": [False, True, False, False],
    })
    counts, supp, rep, is_syn = load_aggregates(raw)
    assert is_syn is False
    # W001/EVENING/2024-01 has a suppressed crime head -> whole key unknown, not counted as 2
    assert not ((counts["cell_id"] == "W001") & (counts["band"] == "EVENING")).any()
    assert len(supp) == 1
    assert counts.loc[counts["cell_id"] == "W002", "n_reports"].sum() == 3
