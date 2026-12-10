# SafeRoute-AI: ML ↔ Backend contract `grid_cell_time_band_v1` (v1.1, proposed)

**Status:** v1.0 was AGREED on 6 Dec 2026 by AI/ML and Backend. v1.1 (branch `feature/ml-improvements`) is a compatible change that needs backend sign-off; see the change log at the end. The ML side is implemented in `ml/src/` and tested on synthetic data only.

**ML inference is OFF in development and production.** The only model so far is synthetic, so it may run only under `ENVIRONMENT=test`. The rule-based scorer stays the default until a model trained on genuine, validated data (police statistics or verified community reports) meets the bar in Section 7 and the team agrees to switch it on.

## 1. Rules that never change
1. The backend's rule-based scorer remains the fallback.
2. When data is missing, the result is `UNKNOWN`. A place with no reported incidents is never `LOW_RISK` without coverage.
3. A model trained on synthetic data is refused outside `ENVIRONMENT=test`.
4. The ML path returns **no numeric risk score**; `class_probabilities` stays `null` until calibration is validated.
5. No personal data from incident sources appears in any artifact, response or log.

## 2. Units
| Item | Value |
|---|---|
| Cell id (grid) | `R{row:03d}C{col:03d}`, 500 m squares from the south-west corner of the project box (`ml/src/config.py`, `GridSpec`). Cell size agreed. The box still has to be checked against the CCMC ward boundaries. |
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
- `risk_level` is one of `LOW_RISK | MODERATE_RISK | HIGH_RISK | UNKNOWN` (agreed). `MEDIUM` is not used; it means `MODERATE_RISK`. `ELEVATED_RISK` is retired: the ML module never outputs it, and the backend and frontend migrate away from it (Section 9).
- `reason` is one of `insufficient_coverage | outside_training_region | invalid_cell_id | invalid_time_band | model_unavailable | synthetic_model_refused | prediction_failed`.
- `cells` keeps the request order and has one entry per input, duplicates included.
- An empty `cells` list returns `status: OK` with `cells: []`.
- Non-string items, empty strings, `"OUTSIDE_GRID"` and other invalid ids → `UNKNOWN` with reason `invalid_cell_id` (or `outside_training_region` for a well-formed id outside the grid).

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
| `feature_store` | **v1.1:** a plain `dict` `{(cell_id, band): {<the 11 feature names>: float (NaN = unknown), "covered": bool}}`. v1.0 artifacts stored a pandas DataFrame, which the backend loader rejects |
| `features_as_of` | `YYYY-MM`, the last data month the features come from |
| `data_period`, `data_source`, `source_types`, `data_hash` | provenance |
| `is_synthetic` | bool |
| `coverage_mode`, `label_thresholds`, `label_horizon_months` | how the labels were made |
| `metrics`, `recommended_for_ml_mode` | test, CV and baseline results; ML mode only when `true` |
| `created_at`, `sklearn_version` | |

- **File:** `ml/models/cell_risk_model.joblib`, set with `ML_CELL_MODEL_PATH` (agreed). The cell-level loader stays separate from the backend's route-level loader and `ML_MODEL_PATH`. Synthetic models are saved as `cell_risk_model.SYNTHETIC_TEST.joblib`.
- **Loading:** once, then cached.
- **Trust:** only artifacts produced by `ml/src/train.py` are loaded.

## 6. Route aggregation (backend, agreed)
| Rule | Proposal |
|---|---|
| Route risk | Highest risk level among the cells that make up ≥ 10% of the route length |
| `UNKNOWN` share | If `UNKNOWN` cells cover > 30% of the route length, the route is `UNKNOWN` |
| No qualifying cell | If no cell covers ≥ 10% of the route, the route is `UNKNOWN` |
| Order of checks | 1) model status not usable → rule-based; 2) `UNKNOWN` share > 30% → `UNKNOWN`; 3) no known cell ≥ 10% → `UNKNOWN`; 4) otherwise the highest level among known cells ≥ 10% |
| Outside-grid length | Counts as `UNKNOWN` length |
| ML mode on | Only if `ENVIRONMENT` is not `test` **and** a team decision has switched it on **and** `status == "OK"`, `is_synthetic == false`, `recommended_for_ml_mode == true`. Under `ENVIRONMENT=test`, synthetic models may run for testing only |
| Response fields | `scoring_mode = "ML"`, `model_version`; `risk_score = null` |
| Preferences | Applied as ranking rules on top of the levels; never change a model output |

## 7. Bar for ML mode
Training data must be genuine. On the time-based held-out test, macro-F1 must beat both the majority-class and persistence baselines by ≥ 0.02. The train–test macro-F1 gap must be ≤ 0.10. All three are computed by `ml/src/train.py` and recorded in the artifact.

## 8. Remaining work
- [ ] Check the project box against the CCMC ward boundaries
- [ ] Backend: cell-level loader + route aggregation (Section 6), with ML off by default
- [ ] Backend + frontend: retire `ELEVATED_RISK` (Section 9)
- [ ] Frontend: how `UNKNOWN` and ML mode are shown
- [ ] Data: police aggregate counts (requested) and/or verified community reports

## 9. Retiring `ELEVATED_RISK` (backend + frontend)
- The ML module already uses only `LOW_RISK | MODERATE_RISK | HIGH_RISK | UNKNOWN`.
- The rule-based scorer currently has four bands (<25, 25–50, 50–75, ≥75). The backend decides the new three-band cut-offs.
- Suggestion: fold the old ELEVATED band (50–75) into `HIGH_RISK`, so no route's risk is understated.
- Remove `ELEVATED_RISK` from `RiskLevel` (backend schema), `VALID_RISK_CLASS_LABELS`, the frontend `RiskLevel` type, badges and tests in the same change.

## 10. Feature order (part of the contract)
`band_morning, band_afternoon, band_evening, band_night, reports_band_3m, reports_band_12m, reports_cell_all_bands_12m, reports_neighbours_band_12m, months_with_reports_band_12m, verified_share_12m, mean_severity_12m`.
Changing names or order is a contract change. `ml/tests/test_contract.py` enforces the order.

## Change log
| Version | Date | Change |
|---|---|---|
| v1.0 | 2026-12-06 | Agreed: labels, separate cell model path, route aggregation, 500 m cells, ML only under `ENVIRONMENT=test` |
| v1.1 | 2026-12-10 | `feature_store` is a plain dict (Section 5), so real artifacts pass the backend loader. Request edge cases documented (Section 4). Feature order written down (Section 10). No backend code change is needed for v1.1 |

## Sign-off
| Role | Name | Date |
|---|---|---|
| AI/ML | | 2026-12-06 (v1.0), 2026-12-10 (v1.1) |
| Backend | | 2026-12-06 (v1.0), v1.1 pending |
