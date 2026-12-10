# Model card: SafeRoute-AI cell risk model (`grid_cell_time_band_v1`)

| Field | Value |
|---|---|
| Model | scikit-learn `DecisionTreeClassifier` (CART, gini), `class_weight="balanced"`, depth ≤ 6 |
| Task | Classify each (≈500 m grid cell, time band) as `LOW_RISK` / `MODERATE_RISK` / `HIGH_RISK` by reports expected in the next 3 months, relative to the training data |
| Region | Coimbatore project box (approximate, set in `config.py`; to be checked against the CCMC ward boundaries) |
| Current artifact | **Synthetic only**: `cell_risk_model.SYNTHETIC_TEST.joblib`, `is_synthetic=True`, `recommended_for_ml_mode=false` |
| Genuine training data | **None yet.** Requested from Coimbatore City Police (anonymised ward × month × band counts). App community reports can be used once there are enough. |

## Intended use
- Gives an estimated, relative risk level per area and time band.
- The backend combines these levels along a route next to its rule-based scorer.
- Every output is labelled as an estimate.

## Not intended for
- Telling anyone that a place is safe.
- Ranking neighbourhoods or communities.
- Policing decisions.
- Any use outside the training region or period.

## Inputs
11 features, documented in `reports/<run>/feature_list.json`:
- one-hot time band;
- reports in the last 3 and 12 months (this cell and band; this cell, all bands; the 8 neighbouring cells);
- months with reports;
- verified share;
- mean severity.

Missing values stay `NaN`. sklearn ≥ 1.3 trees support missing values natively.

## Safety behaviour
- A cell without coverage returns `UNKNOWN`, never `LOW_RISK`:
  - community data counts a cell as covered only if its 3×3 neighbourhood had ≥ 3 reports in 12 months;
  - suppressed official counts make the row uncovered.
- If there's too little data, training stops: a report is written and no model is saved.
- A synthetic model is refused outside `ENVIRONMENT=test`.
- No numeric score and no probabilities are returned; the probabilities aren't calibrated.

## Evaluation
- Time-based hold-out: the last 6 origin months, with a 3-month gap.
- Time-series CV for tuning.
- Reported metrics: macro-F1, per-class precision, recall and F1, confusion matrix.
- Compared against two baselines: majority class, and persistence.
- Overfitting checks: depth curve and train–test gap.

The only numbers so far come from **synthetic** data. They show that the pipeline runs, not that the model works. **No real-world accuracy is claimed.**

## Test results (synthetic only)
See [`docs/ml/ML_TEST_REPORT.md`](../docs/ml/ML_TEST_REPORT.md).
- 82 tests pass and 2 known backend issues are tracked as xfail.
- On synthetic data: test macro-F1 0.452, against 0.312 for the majority baseline and 0.418 for persistence.
- MODERATE and HIGH precision is only 0.16–0.19.
- The chosen depth-2 tree splits only on neighbour report counts.

None of this says anything about real-world accuracy.

## Known limitations and bias
- Reported incidents ≠ incidents. Under-reporting varies by area, time and the people affected.
- Community reports skew toward places where app users are.
- Classes are relative quantiles, so `LOW_RISK` means "fewer reports than most covered cells", not "safe".
- There are no environmental features yet (lighting, footfall, land use).
- Predictions use features as of the last data month. Retrain regularly; the API warns after 6 months.
