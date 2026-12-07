"""Shared fixtures. Tests use a SMALL grid and SYNTHETIC data so they run in seconds."""

import sys
from pathlib import Path

import joblib
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from ml.src.config import GridSpec, SufficiencyRules  # noqa: E402
from ml.src.grid import Grid  # noqa: E402
from ml.src.synthetic import generate_points  # noqa: E402

SMALL_SPEC = GridSpec(min_lat=11.00, min_lng=76.95, max_lat=11.05, max_lng=77.00, cell_size_m=500.0)
LENIENT = SufficiencyRules(min_months_of_data=24, min_train_rows=100, min_test_rows=30,
                           min_rows_per_class_train=5, min_rows_per_class_test=2)


@pytest.fixture(scope="session")
def small_grid():
    return Grid(SMALL_SPEC)


@pytest.fixture(scope="session")
def synthetic_points(small_grid):
    return generate_points("2021-01", "2024-12", n_hotspots=3, base_rate=0.05, hotspot_rate=3.0,
                           seed=7, grid=small_grid, inject_dirty_rows=True)


@pytest.fixture(scope="session")
def trained(synthetic_points, small_grid, tmp_path_factory):
    from ml.src.train import run

    summary, artifact = run(points=synthetic_points, source_name="SYNTHETIC fixture", allow_synthetic=True,
                            grid=small_grid, rules=LENIENT)
    assert summary["status"] == "TRAINED", summary.get("reasons")
    path = tmp_path_factory.mktemp("model") / "cell_risk_model.SYNTHETIC_TEST.joblib"
    joblib.dump(artifact, path)
    return summary, artifact, str(path)
