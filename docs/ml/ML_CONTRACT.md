# SafeRoute-AI: ML ↔ Backend contract `grid_cell_time_band_v1` (v0.2, draft for sign-off)

**Status:** DRAFT. The ML side is implemented in `ml/src/` (branch `feature/ai-ml`) and tested on synthetic data only. The backend does not integrate until both sides sign off below. Items marked **TO AGREE** are open.

## 1. Rules that never change
1. The backend's rule-based scorer remains the fallback.
2. When data is missing, the result is `UNKNOWN`. A place with no reported incidents is never `LOW_RISK` without coverage.
3. A model trained on synthetic data is refused outside `ENVIRONMENT=test`.
4. The ML path returns **no numeric risk score**; `class_probabilities` stays `null` until calibration is validated.
5. No personal data from incident sources appears in any artifact, response or log.

## 2. Units
| Item | Value |
|---|---|
| Cell id (grid) | `R{row:03d}C{col:03d}`, ~500 m squares from the south-west corner of the project box (`ml/src/config.py`, `GridSpec`). **TO AGREE:** cell size; the box must be checked against the CCMC ward boundaries |
| Cell id (area data) | Ward ids such as `W023`, used only when a model is trained on ward-level counts (`cell_system = "ward_or_custom"`) |
| Time band | `MORNING` 06–12 · `AFTERNOON` 12–18 · `EVENING` 18–24 · `NIGHT` 00–06, local IST. Input is case-insensitive |
| CRS | EPSG:4326 |

## 3. Function
```python
from ml.src.predict import predict_cell_risk
predict_cell_risk(cells: list[str], time_band: str,
                  model_path: str | None = None, allow_synthetic: bool = False) -> dict
```
- The backend computes the route's cells: PostGIS, or `ml.src.grid.Grid().cells_along_line(coords)`, which returns `{cell_id, length_m, share}`.
- The backend calls the function **once per route**.
- The function never raises. Every failure maps to a `status`.

## 4. Response (JSON-serialisable)
```json
{
  "contract": "grid_cell_time_band_v1",
  "status": "OK | MODEL_UNAVAILABLE | OUT_OF_REGION | INVALID_INPUT",
  "model_version": "cart-cbe-20261206-791601a995",
  "is_synthetic": false,
  "time_band": "EVENING",
  "features_as_of": "2025-12",
  "cells": [
    {"cell_id": "R020C018", "risk_level": "MODERATE_RISK", "class_probabilities": null,
     "insufficient_data": false, "reason": null, "warnings": []},
    {"cell_id": "R000C000", "risk_level": "UNKNOWN", "class_probabilities": null,
     "insufficient_data": true, "reason": "insufficient_coverage", "warnings": ["..."]}
  ],
  "warnings": ["..."]
}
```
- `risk_level` is one of `LOW_RISK | MODERATE_RISK | HIGH_RISK | UNKNOWN`. **TO AGREE:** the team said "MEDIUM", which maps to `MODERATE_RISK`; `ELEVATED_RISK` is not used by this 3-class model.
- `reason` is one of `insufficient_coverage | outside_training_region | invalid_cell_id | invalid_time_band | model_unavailable | synthetic_model_refused | prediction_failed`.
- `cells` keeps the request order and has one entry per input.

**What the backend does with `status`:**
- `MODEL_UNAVAILABLE`, `OUT_OF_REGION` → use the rule-based scorer and add an explanation.
- `INVALID_INPUT` → a bug in the backend call; log it.

## 5. Model artifact (joblib dict)
| Key | Notes |
|---|---|
| `model_format` | `"grid_cell_time_band_v1"`. The backend's route-level loader already rejects this format, so the two never mix |
| `model` | fitted `DecisionTreeClassifier` |
| `feature_names` | 11 names, in order (see `feature_list.json`) |
| `class_labels` | strings only |
| `model_version` | `cart-cbe-<date>-<data hash>`, plus `-SYNTHETIC` when synthetic |
| `training_region_bbox` | `(min_lat, min_lng, max_lat, max_lng)`, the backend's order |
| `grid`, `cell_system`, `covered_cells` | grid spec and covered cells |
| `feature_store`, `features_as_of` | features per (cell, band) as of the last data month |
| `data_period`, `data_source`, `source_types`, `data_hash` | provenance |
| `is_synthetic` | bool |
| `coverage_mode`, `label_thresholds`, `label_horizon_months` | how the labels were made |
| `metrics`, `recommended_for_ml_mode` | test, CV and baseline results; ML mode only when `true` |
| `created_at`, `sklearn_version` | |

- **File:** `ml/models/cell_risk_model.joblib`, set with `ML_CELL_MODEL_PATH`. **TO AGREE:** we keep it separate from the backend's route-level `ML_MODEL_PATH`. Synthetic models are saved as `cell_risk_model.SYNTHETIC_TEST.joblib`.
- **Loading:** once, then cached.
- **Trust:** only artifacts produced by `ml/src/train.py` are loaded.

## 6. Route aggregation (backend) **TO AGREE**
| Rule | Proposal |
|---|---|
| Route risk | Highest risk level among the cells that make up ≥ 10% of the route length |
| `UNKNOWN` share | If `UNKNOWN` cells cover > 30% of the route length, the route is `UNKNOWN` |
| ML mode on | Only if `status == "OK"`, `is_synthetic == false` and `recommended_for_ml_mode == true` |
| Response fields | `scoring_mode = "ML"`, `model_version`; `risk_score = null` |
| Preferences | Applied as ranking rules on top of the levels; never change a model output |

## 7. Bar for ML mode
Training data must be genuine. On the time-based held-out test, macro-F1 must beat both the majority-class and persistence baselines by ≥ 0.02. The train–test macro-F1 gap must be ≤ 0.10. All three are computed by `ml/src/train.py` and recorded in the artifact.

## 8. Open items
- [ ] Cell size and project box (check against the CCMC wards)
- [ ] 3 vs 4 risk classes; MEDIUM → MODERATE_RISK
- [ ] Route aggregation thresholds (Section 6)
- [ ] Model path variable name (`ML_CELL_MODEL_PATH`)
- [ ] How the frontend shows `UNKNOWN` and ML mode
- [ ] Data source: police counts (requested) and/or app community reports

## Sign-off
| Role | Name | Date |
|---|---|---|
| AI/ML | | |
| Backend | | |
