from datetime import datetime

import pandas as pd
import pytest

from ml.src.grid import Grid
from ml.src.time_bands import band_for_datetime, band_for_hour, normalize_band, to_local


def test_point_maps_to_cell_and_centroid_round_trips(small_grid: Grid):
    cid = small_grid.cell_for_point(11.012, 76.963)
    assert cid is not None and small_grid.is_valid_id(cid)
    lat, lng = small_grid.cell_centroid(cid)
    assert small_grid.cell_for_point(lat, lng) == cid


def test_points_outside_grid_are_not_snapped(small_grid: Grid):
    assert small_grid.cell_for_point(12.97, 77.59) is None
    assert small_grid.cell_for_point(float("nan"), 77.0) is None


def test_neighbour_counts(small_grid: Grid):
    assert len(small_grid.neighbours("R000C000")) == 3
    assert len(small_grid.neighbours(small_grid.make_id(3, 3))) == 8


def test_cells_along_line_shares_sum_to_one(small_grid: Grid):
    segs = small_grid.cells_along_line([(11.005, 76.955), (11.03, 76.99)])
    assert segs and abs(sum(s["share"] for s in segs) - 1.0) < 1e-3
    assert all(small_grid.is_valid_id(s["cell_id"]) for s in segs)


def test_invalid_ids():
    g = Grid()
    assert not g.is_valid_id("R999C999")
    assert not g.is_valid_id("W023")
    assert g.parse_id("hello") is None


@pytest.mark.parametrize("hour,band", [(0, "NIGHT"), (5, "NIGHT"), (6, "MORNING"), (11, "MORNING"),
                                       (12, "AFTERNOON"), (17, "AFTERNOON"), (18, "EVENING"), (23, "EVENING")])
def test_band_boundaries(hour, band):
    assert band_for_hour(hour) == band


def test_timezone_conversion_to_ist():
    # 00:30 UTC == 06:00 IST -> MORNING
    s = to_local(pd.Series(["2025-01-01T00:30:00+00:00", "2025-01-01T20:15:00", None, "garbage"]))
    assert s.iloc[0].hour == 6 and s.iloc[1].hour == 20
    assert pd.isna(s.iloc[2]) and pd.isna(s.iloc[3])
    assert band_for_datetime(datetime(2025, 1, 1, 21, 0)) == "EVENING"


def test_normalize_band():
    assert normalize_band(" evening ") == "EVENING"
    assert normalize_band("dusk") is None
    assert normalize_band(None) is None
