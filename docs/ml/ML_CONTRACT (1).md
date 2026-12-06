# SafeRoute-AI — ML ↔ Backend Contract (v0.1, draft)

**Status:** draft. It was agreed in principle on 5 Dec 2026 between AI/ML (`feature/ai-ml`) and Backend (`feature/backend-route-evaluation`). Neither side implements against it until both sign off below.

**Target city:** Coimbatore (Coimbatore City Municipal Corporation, 100 wards).

## 1. Rules that never change

1. The rule-based scorer is always available as the fallback.
2. If data is missing, the risk level is `UNKNOWN`. Missing data never means `LOW_RISK`.
3. Having no reports near a route is **not** evidence of safety.
4. A model trained on synthetic data is never used outside `ENVIRONMENT=test`.
5. The ML path never produces an uncalibrated 0–100 risk number.
6. No API, log or response contains personal data from incident sources.

## 2. Spatial and time units

| Item | Value |
|---|---|
| Spatial unit | `cell_id`: ward number (`W001`–`W100`) in v1. A grid (e.g. 250–500 m) may replace it later, depending on the police data received. |
| Time band | `MORNING` 06–12, `AFTERNOON` 12–18, `EVENING` 18–24, `NIGHT` 00–06, in local time (Asia/Kolkata) |
| CRS | EPSG:4326 for storage. Use geography casts for metres. |

## 3. Interface (`ml/src/predict.py`)

```python
def predict_cell_risk(cells: list[str], time_band: str) -> CellRiskResult: ...
```

**Backend responsibilities:**
- Find the cells a route passes through, and the share of the route's length in each.
- Work out the current time band.
- Call the function **once per route**.
- Aggregate the per-cell results into a route result (Section 5).

**ML responsibilities:**
- Validate the inputs.
- Look up or compute each cell's features from the model's own feature table.
- Return one result per cell.
- Never raise an exception to the caller.

### Output

```python
CellRiskResult = {
  "status": "OK" | "MODEL_UNAVAILABLE" | "OUT_OF_REGION" | "INVALID_INPUT",
  "model_version": "cart-cbe-v0.1.0" | None,
  "time_band": "EVENING",
  "cells": [
    {
      "cell_id": "W023",
      "risk_level": "LOW_RISK" | "MODERATE_RISK" | "ELEVATED_RISK" | "HIGH_RISK" | "UNKNOWN",
      "class_probabilities": None,      # only once calibration is validated (Section 7)
      "insufficient_data": bool,        # True -> risk_level must be "UNKNOWN"
      "warnings": [str],
    },
  ],
  "warnings": [str],
}
```

- `MODEL_UNAVAILABLE`: the model file is missing, invalid, synthetic outside test, or has the wrong schema. The backend uses the rule-based scorer.
- `OUT_OF_REGION`: none of the cells are in the model's training region. The backend uses the rule-based scorer and adds an explanation.
- Unknown `cell_id`s come back as `UNKNOWN` with a warning. They are never dropped silently.

## 4. Model artifact

The model is saved with joblib as a **dict**. A bare estimator is not accepted.

| Key | Type | Notes |
|---|---|---|
| `model` | fitted `DecisionTreeClassifier` | |
| `feature_names` | `list[str]` | Exact order used in training |
| `class_labels` | `list[str]` | Strings from the risk-level set only, never integers |
| `model_version` | `str` | Semantic version, e.g. `cart-cbe-v0.1.0` |
| `training_region` | `{"cells": [...], "bbox": [minLon, minLat, maxLon, maxLat]}` | Used for the `OUT_OF_REGION` check |
| `data_period` | `{"start": "YYYY-MM", "end": "YYYY-MM"}` | |
| `data_sources` | `list[str]` | Provenance, e.g. "Coimbatore City Police aggregate, letter ref …" |
| `is_synthetic` | `bool` | `True` → refused unless `ENVIRONMENT=test` |
| `metrics` | `dict` | Held-out, time-split macro-F1, per-class precision and recall, baseline comparison |
| `created_at` | ISO datetime | |

- **Location:** `ML_MODEL_PATH`. The default is `<repo-root>/ml/models/cart_model.joblib`. The file is git-ignored and regenerated with `python -m ml.src.train`.
- **Loading:** loaded once at app startup (or cached), not on every request.
- **Trust:** only files produced by our own training script are loaded, never an uploaded file.

## 5. Route aggregation (backend)

- **`route_risk_level`:** the highest risk level among the cells that cover at least `X`% of the route length (`X` to be agreed; proposal 10%).
- **`UNKNOWN` share:** if `UNKNOWN` cells cover more than `Y`% of the route (proposal 30%), the route is `UNKNOWN`.
- **Explanations:** list which cells drove the result, in plain words. No raw counts.
- **Preferences:** in ML mode, user preferences (e.g. `avoid_high_incident_zones`) are applied as ranking rules on top of the levels. They never change a model output.

## 6. Response fields added for the frontend

`scoring_mode` (`RULE_BASED` | `ML`), `model_version`, and `risk_score`. In ML mode `risk_score` is `null`.

## 7. Evaluation required before `ML` mode is switched on

- Train on genuine data only (see `docs/ml/` data research), with a time-based split (e.g. train 2021–2023, test 2024+).
- Report the confusion matrix, per-class precision, recall and F1, and macro-F1.
- Compare against (a) always predicting the majority class and (b) the rule-based scorer.
- `class_probabilities` may be returned only after a calibration check (reliability curve or Brier score) on held-out data.
- If the model doesn't beat both baselines, ML mode stays off.

## 8. Open items

- [ ] `X` and `Y` thresholds in Section 5
- [ ] Ward vs grid: decided once police data arrives
- [ ] Frontend display for `UNKNOWN` cells and ML mode
- [ ] Contract version bump process

## Sign-off

| Role | Name | Date |
|---|---|---|
| AI/ML | | |
| Backend | | |
