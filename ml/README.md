# SafeRoute-AI ML module: grid cell × time band risk model

Contract: **`grid_cell_time_band_v1`** (see [`docs/ml/ML_CONTRACT.md`](../docs/ml/ML_CONTRACT.md)).
The module stands alone and imports nothing from `backend/`.

> **Status (Dec 2026):** the pipeline is built and tested, but **no genuine Coimbatore incident data exists yet**.
> The only model trained so far uses **synthetic test data**. It carries `is_synthetic=True`, and `predict_cell_risk`
> refuses it outside `ENVIRONMENT=test`. Until a model trained on real data passes the bar in
> [Evaluation](#evaluation), the backend keeps its rule-based scorer.

## What it does

1. **Cleans** point incidents, or loads area counts (e.g. police ward × month × band).
   - Drops invalid coordinates, missing or future timestamps, points outside the grid, and points whose stated precision is coarser than half a cell.
   - Removes duplicates: the same id, or the same place within ~11 m, the same 10 minutes and the same category.
   - Every drop is counted in the report. Nothing is imputed or moved.
2. **Grids** the city into ~500 m cells (`R012C034`) and splits each day into four **time bands** in IST:
   `MORNING` 06–12 · `AFTERNOON` 12–18 · `EVENING` 18–24 · `NIGHT` 00–06.
3. **Builds features** for each (cell, band, month). It uses only the past 3 and 12 months, so there's no leakage.
   The feature list is in `reports/<run>/feature_list.json`.
4. **Labels** each row by the number of reports in the **next 3 months**: `LOW_RISK` / `MODERATE_RISK` / `HIGH_RISK`.
   The thresholds are fitted on training rows only.
5. **Trains** a CART `DecisionTreeClassifier`:
   - `class_weight="balanced"` for imbalance;
   - time-series CV with a 3-month gap for depth and leaf size;
   - final test on the last 6 months, which are never used in training.
6. **Evaluates** with macro-F1, per-class precision, recall and F1, and a confusion matrix.
   - Compares against two baselines: the majority class, and persistence (last quarter's count).
   - Checks for overfitting with a depth curve and the train–test gap.
   - Includes the decision rules as text.
7. **Refuses to guess.** Cells without coverage are `UNKNOWN`. Too little data ⇒ `INSUFFICIENT_DATA` report and **no model file**.

## Setup (Windows PowerShell, from the repo root)

```powershell
py -3.10 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r ml\requirements.txt
```

## Run the tests

```powershell
python -m pytest ml\tests -q -rxX
```

Expected: `82 passed, 2 xfailed`. The 2 xfails are known **backend** issues (UTC time bands; fallback coverage). They pass automatically once the backend fixes them, then their markers should be removed.
`test_backend_integration.py` loads the backend's `cell_model_loader.py` and `cell_aggregator.py` read-only, and is skipped if the backend isn't present.

## Train on synthetic data (pipeline check only)

```powershell
python -m ml.src.synthetic --out ml\dataset\synthetic\SYNTHETIC_points.csv
python -m ml.src.train --points ml\dataset\synthetic\SYNTHETIC_points.csv --source-name "SYNTHETIC test data" --allow-synthetic --report-dir ml\reports\synthetic_demo
```

Outputs:
- `ml\models\cell_risk_model.SYNTHETIC_TEST.joblib` (git-ignored)
- `ml\reports\synthetic_demo\`:
  - `evaluation_report.md`
  - `training_summary.json`
  - `feature_list.json`
  - `model_metadata.json`
  - `sample_prediction.json`

## Train on genuine data

**A. Point incidents (CSV).**
- Required columns: `latitude`, `longitude`, `category`, `occurred_at`.
- Optional: `id`, `severity` (1–5), `is_verified`, `source_type`, `source_name`, `location_precision_m`.

```powershell
python -m ml.src.train --points ml\dataset\incidents.csv --source-name "SafeRoute community reports, export 2027-01-15" --source-type community --coverage-mode community
```

To export from the app database (the table has `reported_at`, not `occurred_at`, so the time bands may shift):

```sql
COPY (
  SELECT id::text, ST_Y(location) AS latitude, ST_X(location) AS longitude, reported_at,
         incident_type AS category, severity, is_verified, 'community' AS source_type
  FROM incident_reports WHERE is_active
) TO STDOUT WITH CSV HEADER;
```

Then add `--time-column reported_at`.

**B. Area counts (e.g. from the police).**
- Required columns: `cell_id` (ward id like `W023`, or a grid id), `period` (`YYYY-MM`), `time_band`, `count`.
- Optional: `crime_head`, `suppressed`.
- Suppressed counts become UNKNOWN. They are never treated as zero.

```powershell
python -m ml.src.train --aggregates ml\dataset\police_counts.csv --source-name "Coimbatore City Police aggregate, letter ref ..."
```

Exit codes: `0` model trained · `2` insufficient data (report written, no model) · `1` input error.

## Predict

```python
from ml.src.predict import predict_cell_risk
predict_cell_risk(["R020C018", "R020C019"], "EVENING")
```

- The model path comes from `ML_CELL_MODEL_PATH`; the default is `ml/models/cell_risk_model.joblib`.
- The model is loaded once and cached.
- A synthetic model only runs when `ENVIRONMENT=test` or with `allow_synthetic=True`.
- For the response format, see `docs/ml/ML_CONTRACT.md` and `ml/reports/synthetic_demo/sample_prediction.json`.

The backend can map a route to cells with PostGIS, or with `Grid().cells_along_line([(lat, lng), ...])`, which returns each cell and its share of the route length.

## Evaluation

ML mode should only be switched on (`recommended_for_ml_mode = true` in the metadata) when **all** of these hold:
- the model was trained on genuine data;
- test macro-F1 beats both baselines by ≥ 0.02;
- the train–test macro-F1 gap is ≤ 0.10.

Otherwise the backend stays on its rule-based scorer.

## Files

| File | Purpose |
|---|---|
| `src/config.py` | All tunable choices (grid box, bands, windows, thresholds, sufficiency rules) |
| `src/grid.py` | Cell ids, point → cell, neighbours, route → cells |
| `src/time_bands.py` | IST time bands |
| `src/preprocessing.py` | Validation, cleaning, deduplication, aggregation; area-count loader |
| `src/features.py` | Leak-free features, coverage, labels |
| `src/train.py` | CLI: sufficiency gate, CV tuning, training, evaluation, artifact |
| `src/evaluate.py` | Metrics, baselines, Markdown report |
| `src/predict.py` | `predict_cell_risk()` |
| `src/synthetic.py` | **Synthetic** data for tests and demos only |
| `tests/` | 84 tests: contract (grid, 11-feature order, schemas, classes, bands, bad input), backend integration with a real artifact, leakage, UNKNOWN rule, synthetic refusal, insufficient-data gate. Results: [`docs/ml/ML_TEST_REPORT.md`](../docs/ml/ML_TEST_REPORT.md) |

The older files `ml/predict.py`, `ml/preprocessing.py` and `ml/train.py` are left untouched until the team agrees how to retire them.
