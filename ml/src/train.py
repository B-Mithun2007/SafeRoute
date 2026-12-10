"""Train and evaluate the grid_cell_time_band_v1 CART model.

Examples
--------
# Genuine point data exported from the app / an official source:
python -m ml.src.train --points ml/dataset/incidents.csv --source-name "SafeRoute community reports" \
    --source-type community --coverage-mode community

# Aggregated official counts (e.g. police ward x month x band):
python -m ml.src.train --aggregates ml/dataset/police_ward_counts.csv --source-name "Coimbatore City Police, letter ref ..."

# Pipeline test on SYNTHETIC data (model is flagged is_synthetic=True):
python -m ml.src.synthetic --out ml/dataset/synthetic/SYNTHETIC_points.csv
python -m ml.src.train --points ml/dataset/synthetic/SYNTHETIC_points.csv --source-name synthetic --allow-synthetic

Exit codes: 0 trained · 2 insufficient data (report written, NO model saved) · 1 error.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from dataclasses import asdict
from datetime import datetime, timezone
from itertools import product
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.tree import DecisionTreeClassifier, export_text

from ml.src.config import (
    CONTRACT_NAME,
    CV_SPLITS,
    DEFAULT_ARTIFACT_NAME,
    DEFAULT_GRID,
    DEFAULT_SUFFICIENCY,
    LABEL_HORIZON_MONTHS,
    PARAM_GRID,
    RANDOM_STATE,
    RISK_CLASSES,
    TEST_MONTHS,
    SufficiencyRules,
)
from ml.src.evaluate import class_distribution, classification_metrics, write_report
from ml.src.features import (
    FEATURE_DOCS,
    FEATURE_NAMES,
    InsufficientLabelSpread,
    apply_thresholds,
    build_panel,
    build_rows,
    fit_thresholds,
    month_range,
    store_to_dict,
)
from ml.src.grid import Grid
from ml.src.preprocessing import aggregate_points, clean_points, load_aggregates

MIN_MARGIN_OVER_BASELINES = 0.02
OVERFIT_FLAG_GAP = 0.10

LIMITATIONS_COMMON = [
    "Predicts REPORTED incidents, not all incidents: under-reporting differs by place, time and group, so a low class can reflect low reporting.",
    "Classes are relative to the training data (quantile thresholds), not absolute safety ratings, and never a guarantee of safety.",
    "Cells or bands without coverage are UNKNOWN; the model gives no answer there.",
    "Only past report counts, verification share and severity are used; lighting, footfall, transport and land use are not available yet.",
    "Valid only inside the training region and period; predictions use features as of the last month in the data and age as time passes.",
]


class InsufficientData(Exception):
    def __init__(self, reasons: List[str]):
        super().__init__("; ".join(reasons))
        self.reasons = reasons


# ---------------------------------------------------------------------------
# time-series CV over origin months with a gap
# ---------------------------------------------------------------------------
def time_folds(origins: Sequence[int], n_splits: int, gap: int) -> List[Tuple[List[int], List[int]]]:
    """Expanding-window folds on sorted origin months; train origins end `gap` before validation starts."""
    u = sorted(set(int(o) for o in origins))
    if len(u) < n_splits + 2:
        return []
    fold = max(1, len(u) // (n_splits + 1))
    out = []
    for k in range(1, n_splits + 1):
        val = u[k * fold : (k + 1) * fold] if k < n_splits else u[k * fold :]
        if not val:
            continue
        train = [o for o in u if o + gap < val[0]]  # training labels end before validation starts
        if train:
            out.append((train, val))
    return out


def _fit(X, y, max_depth, min_samples_leaf) -> DecisionTreeClassifier:
    m = DecisionTreeClassifier(
        criterion="gini",
        max_depth=max_depth,
        min_samples_leaf=min_samples_leaf,
        class_weight="balanced",
        random_state=RANDOM_STATE,
    )
    m.fit(X, y)
    return m


def tune(train_df: pd.DataFrame, gap: int) -> Dict:
    folds = time_folds(train_df["origin_idx"], CV_SPLITS, gap)
    if not folds:
        raise InsufficientData(["Too few training months for time-series cross-validation."])
    results = []
    for md, msl in product(PARAM_GRID["max_depth"], PARAM_GRID["min_samples_leaf"]):
        scores = []
        for tr, va in folds:
            a = train_df[train_df["origin_idx"].isin(tr)]
            b = train_df[train_df["origin_idx"].isin(va)]
            if a["label"].nunique() < 2 or b.empty:
                continue
            m = _fit(a[list(FEATURE_NAMES)], a["label"], md, msl)
            scores.append(classification_metrics(b["label"], m.predict(b[list(FEATURE_NAMES)]))["macro_f1"])
        if scores:
            results.append({"max_depth": md, "min_samples_leaf": msl, "mean": float(np.mean(scores)), "std": float(np.std(scores))})
    if not results:
        raise InsufficientData(["Cross-validation folds had too few classes to score."])
    # best mean; ties -> shallower, then larger leaves (simpler tree)
    best = sorted(results, key=lambda r: (-round(r["mean"], 4), r["max_depth"], -r["min_samples_leaf"]))[0]
    return {
        "n_splits": len(folds),
        "best_params": {"max_depth": best["max_depth"], "min_samples_leaf": best["min_samples_leaf"]},
        "best_score": round(best["mean"], 4),
        "best_std": round(best["std"], 4),
        "all": results,
    }


# ---------------------------------------------------------------------------
# main pipeline
# ---------------------------------------------------------------------------
def run(
    points: Optional[pd.DataFrame] = None,
    aggregates: Optional[pd.DataFrame] = None,
    source_name: str = "",
    source_type: Optional[str] = None,
    coverage_mode: str = "community",
    covered_cells: Optional[Sequence[str]] = None,
    time_column: str = "occurred_at",
    allow_synthetic: bool = False,
    grid: Optional[Grid] = None,
    rules: SufficiencyRules = DEFAULT_SUFFICIENCY,
) -> Tuple[Dict, Optional[Dict]]:
    """Returns (summary, artifact). artifact is None when data is insufficient."""
    if (points is None) == (aggregates is None):
        raise ValueError("Give exactly one of points or aggregates.")
    if not source_name:
        raise ValueError("source_name is required (data provenance).")
    grid = grid or Grid(DEFAULT_GRID)
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    summary: Dict = {"contract": CONTRACT_NAME, "data_source": source_name, "created_at": created_at, "coverage_mode": coverage_mode}

    # 1. preprocess
    suppressed = None
    if points is not None:
        clean, rep, is_syn = clean_points(points, grid, time_column=time_column, default_source_type=source_type)
        counts = aggregate_points(clean)
        cell_system = "grid"
        cells = grid.all_cell_ids()
        neighbours = grid.neighbour_index()
        source_types = sorted(clean["source_type"].unique().tolist())
        if coverage_mode == "complete" and covered_cells is None:
            covered_cells = sorted(counts["cell_id"].unique().tolist())
            rep.notes.append("complete coverage: no coverage file given, so only cells with >=1 report are treated as covered (conservative).")
    else:
        counts, suppressed, rep, is_syn = load_aggregates(aggregates, grid=None)
        coverage_mode = "complete"
        summary["coverage_mode"] = coverage_mode
        all_ids = sorted(set(counts["cell_id"]) | set(suppressed["cell_id"]))
        is_grid = all(grid.is_valid_id(c) for c in all_ids)
        cell_system = "grid" if is_grid else "ward_or_custom"
        cells = grid.all_cell_ids() if is_grid else all_ids
        neighbours = grid.neighbour_index() if is_grid else None
        covered_cells = covered_cells or all_ids
        source_types = sorted(aggregates.get("source_type", pd.Series(["official_record"])).dropna().unique().tolist())

    summary.update({"cleaning": rep.as_dict(), "is_synthetic": bool(is_syn), "cell_system": cell_system, "source_types": source_types})
    if is_syn and not allow_synthetic:
        raise ValueError("Input is synthetic_test data. Re-run with --allow-synthetic to test the pipeline (model will be flagged synthetic).")

    reasons: List[str] = []
    if counts.empty:
        reasons.append("No usable incidents after cleaning.")
        summary.update({"status": "INSUFFICIENT_DATA", "reasons": reasons})
        return summary, None

    months = month_range(counts["month"].min(), counts["month"].max())
    summary["data_period"] = f"{months[0]}..{months[-1]}"
    if len(months) < rules.min_months_of_data:
        reasons.append(f"Only {len(months)} months of data; at least {rules.min_months_of_data} needed.")

    # 2. features + labels
    panel = build_panel(counts, cells, months, neighbours, suppressed)
    rows = build_rows(panel, coverage_mode, covered_cells=covered_cells, with_labels=True)
    uncovered = int((~rows["covered"]).sum()) if len(rows) else 0
    rows = rows[rows["covered"] & rows["future_count"].notna()].copy()

    origins = sorted(rows["origin_idx"].unique().tolist()) if len(rows) else []
    if len(origins) < TEST_MONTHS + LABEL_HORIZON_MONTHS + CV_SPLITS + 2:
        reasons.append(f"Only {len(origins)} usable origin months; need >= {TEST_MONTHS + LABEL_HORIZON_MONTHS + CV_SPLITS + 2}.")
    if reasons:
        summary.update({"status": "INSUFFICIENT_DATA", "reasons": reasons, "row_counts": {"covered_labelled": len(rows), "uncovered_excluded": uncovered}})
        return summary, None

    test_orig = origins[-TEST_MONTHS:]
    train_orig = [o for o in origins if o + LABEL_HORIZON_MONTHS < test_orig[0]]
    train = rows[rows["origin_idx"].isin(train_orig)].copy()
    test = rows[rows["origin_idx"].isin(test_orig)].copy()

    try:
        th = fit_thresholds(train["future_count"])
    except InsufficientLabelSpread as exc:
        summary.update({"status": "INSUFFICIENT_DATA", "reasons": [str(exc)]})
        return summary, None
    train["label"] = apply_thresholds(train["future_count"], th)
    test["label"] = apply_thresholds(test["future_count"], th)

    dist_tr, dist_te = class_distribution(train["label"]), class_distribution(test["label"])
    row_counts = {"train": len(train), "test": len(test), "uncovered_excluded": uncovered}
    if len(train) < rules.min_train_rows:
        reasons.append(f"{len(train)} training rows; need >= {rules.min_train_rows}.")
    if len(test) < rules.min_test_rows:
        reasons.append(f"{len(test)} test rows; need >= {rules.min_test_rows}.")
    for lab in RISK_CLASSES:
        if dist_tr[lab] < rules.min_rows_per_class_train:
            reasons.append(f"Class {lab}: {dist_tr[lab]} training rows; need >= {rules.min_rows_per_class_train}.")
        if dist_te[lab] < rules.min_rows_per_class_test:
            reasons.append(f"Class {lab}: {dist_te[lab]} test rows; need >= {rules.min_rows_per_class_test}.")
    if reasons:
        summary.update({"status": "INSUFFICIENT_DATA", "reasons": reasons, "row_counts": row_counts,
                        "class_distribution": {"train": dist_tr, "test": dist_te}, "label_thresholds": th.as_dict()})
        return summary, None

    # 3. tune + fit
    try:
        cv = tune(train, gap=LABEL_HORIZON_MONTHS)
    except InsufficientData as exc:
        summary.update({"status": "INSUFFICIENT_DATA", "reasons": exc.reasons, "row_counts": row_counts})
        return summary, None
    bp = cv["best_params"]
    Xtr, Xte = train[list(FEATURE_NAMES)], test[list(FEATURE_NAMES)]
    model = _fit(Xtr, train["label"], bp["max_depth"], bp["min_samples_leaf"])
    m_train = classification_metrics(train["label"], model.predict(Xtr))
    m_test = classification_metrics(test["label"], model.predict(Xte))

    # 4. baselines
    majority = max(dist_tr, key=dist_tr.get)
    baselines = {
        "majority class (always " + majority + ")": classification_metrics(test["label"], [majority] * len(test)),
        "persistence (last 3 months' count, same thresholds)": classification_metrics(
            test["label"], apply_thresholds(test["reports_band_3m"], th).fillna(majority)
        ),
    }
    beats = all(m_test["macro_f1"] >= b["macro_f1"] + MIN_MARGIN_OVER_BASELINES for b in baselines.values())

    # 5. overfitting
    curve = []
    for d in PARAM_GRID["max_depth"]:
        m = _fit(Xtr, train["label"], d, bp["min_samples_leaf"])
        curve.append({"max_depth": d,
                      "train_macro_f1": classification_metrics(train["label"], m.predict(Xtr))["macro_f1"],
                      "test_macro_f1": classification_metrics(test["label"], m.predict(Xte))["macro_f1"]})
    gap = round(m_train["macro_f1"] - m_test["macro_f1"], 4)

    # 6. feature store for prediction (features as of the LAST month, no labels)
    store = build_rows(panel, coverage_mode, covered_cells=covered_cells, origins=[len(months) - 1], with_labels=False)
    store = store[["cell_id", "band", "covered", *FEATURE_NAMES]].reset_index(drop=True)

    data_hash = hashlib.sha256(counts.sort_values(["cell_id", "band", "month"]).to_csv(index=False).encode()).hexdigest()[:10]
    version = f"cart-cbe-{datetime.now(timezone.utc):%Y%m%d}-{data_hash}" + ("-SYNTHETIC" if is_syn else "")
    recommended = bool(beats and not is_syn and not (gap > OVERFIT_FLAG_GAP))

    limitations = list(LIMITATIONS_COMMON)
    if is_syn:
        limitations.insert(0, "TRAINED ON SYNTHETIC DATA: metrics show the pipeline works, nothing about real-world risk.")
    if cell_system != "grid":
        limitations.append("Area units are wards/custom ids, so neighbour features are unavailable (NaN).")
    if time_column != "occurred_at":
        limitations.append(f"Time bands come from '{time_column}', which may be the report time rather than the incident time.")

    a, b, c, d = grid.extent
    covered_list = sorted(store.loc[store["covered"], "cell_id"].unique().tolist())
    summary.update(
        {
            "status": "TRAINED",
            "model_version": version,
            "label_horizon_months": LABEL_HORIZON_MONTHS,
            "label_thresholds": th.as_dict(),
            "split": {"train_origins": f"{months[train_orig[0]]}..{months[train_orig[-1]]}",
                      "test_origins": f"{months[test_orig[0]]}..{months[test_orig[-1]]}"},
            "row_counts": row_counts,
            "class_distribution": {"train": dist_tr, "test": dist_te},
            "cv": {k: v for k, v in cv.items() if k != "all"},
            "cv_grid": cv["all"],
            "train": m_train,
            "test": m_test,
            "baselines": baselines,
            "min_margin_over_baselines": MIN_MARGIN_OVER_BASELINES,
            "beats_baselines": bool(beats),
            "recommended_for_ml_mode": recommended,
            "overfit": {"train_test_gap": gap, "flag_threshold": OVERFIT_FLAG_GAP, "flagged": bool(gap > OVERFIT_FLAG_GAP), "depth_curve": curve},
            "feature_importance": dict(sorted(((f, round(float(v), 4)) for f, v in zip(FEATURE_NAMES, model.feature_importances_)), key=lambda kv: -kv[1])),
            "tree_rules": export_text(model, feature_names=list(FEATURE_NAMES), decimals=2),
            "limitations": limitations,
            "covered_cells_at_as_of": len(covered_list),
        }
    )

    artifact = {
        "model_format": CONTRACT_NAME,
        "model": model,
        "feature_names": list(FEATURE_NAMES),
        "class_labels": [str(c) for c in model.classes_],
        "model_version": version,
        "training_region_bbox": [a, b, c, d],          # (min_lat, min_lng, max_lat, max_lng) - backend order
        "grid": grid.spec.as_dict(),
        "cell_system": cell_system,
        "covered_cells": covered_list,
        "feature_store": store_to_dict(store),   # plain dict (contract v1.1)
        "features_as_of": months[-1],
        "data_period": summary["data_period"],
        "data_source": source_name,
        "source_types": source_types,
        "data_hash": data_hash,
        "is_synthetic": bool(is_syn),
        "coverage_mode": coverage_mode,
        "label_thresholds": th.as_dict(),
        "label_horizon_months": LABEL_HORIZON_MONTHS,
        "metrics": {"test": m_test, "cv": summary["cv"], "baselines": {k: v["macro_f1"] for k, v in baselines.items()}},
        "recommended_for_ml_mode": recommended,
        "created_at": created_at,
        "sklearn_version": sklearn.__version__,
    }
    return summary, artifact


def save_outputs(summary: Dict, artifact: Optional[Dict], model_dir: Path, report_dir: Path) -> Dict[str, str]:
    report_dir.mkdir(parents=True, exist_ok=True)
    paths: Dict[str, str] = {}
    (report_dir / "evaluation_report.md").write_text(write_report(summary), encoding="utf-8")
    paths["report"] = str(report_dir / "evaluation_report.md")
    (report_dir / "training_summary.json").write_text(json.dumps(summary, indent=2, default=str), encoding="utf-8")
    paths["summary"] = str(report_dir / "training_summary.json")
    (report_dir / "feature_list.json").write_text(json.dumps(
        {"contract": CONTRACT_NAME, "feature_names": list(FEATURE_NAMES), "features": FEATURE_DOCS,
         "missing_values": "NaN (never replaced with 0)", "class_labels": list(RISK_CLASSES)}, indent=2), encoding="utf-8")
    paths["features"] = str(report_dir / "feature_list.json")
    if artifact is not None:
        model_dir.mkdir(parents=True, exist_ok=True)
        name = DEFAULT_ARTIFACT_NAME.replace(".joblib", ".SYNTHETIC_TEST.joblib") if artifact["is_synthetic"] else DEFAULT_ARTIFACT_NAME
        joblib.dump(artifact, model_dir / name)
        paths["model"] = str(model_dir / name)
        meta = {k: v for k, v in artifact.items() if k not in ("model", "feature_store", "covered_cells")}
        meta["n_covered_cells"] = len(artifact["covered_cells"])
        (report_dir / "model_metadata.json").write_text(json.dumps(meta, indent=2, default=str), encoding="utf-8")
        paths["metadata"] = str(report_dir / "model_metadata.json")
    return paths


def main(argv: Optional[Sequence[str]] = None) -> int:
    p = argparse.ArgumentParser(description="Train the grid_cell_time_band_v1 CART model.")
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--points", help="CSV of point incidents")
    src.add_argument("--aggregates", help="CSV of cell/ward x month x band counts")
    p.add_argument("--source-name", required=True, help="Where the data came from (kept in the model metadata)")
    p.add_argument("--source-type", choices=["community", "official_record", "synthetic_test"], help="If the CSV has no source_type column")
    p.add_argument("--coverage-mode", choices=["community", "complete"], default="community")
    p.add_argument("--coverage-cells", help="Optional text file: one covered cell id per line")
    p.add_argument("--time-column", default="occurred_at")
    p.add_argument("--allow-synthetic", action="store_true", help="Permit synthetic_test input (pipeline testing only)")
    p.add_argument("--model-dir", default="ml/models")
    p.add_argument("--report-dir", default="ml/reports/latest")
    a = p.parse_args(argv)

    covered = None
    if a.coverage_cells:
        covered = [ln.strip() for ln in Path(a.coverage_cells).read_text().splitlines() if ln.strip()]
    pts = pd.read_csv(a.points) if a.points else None
    agg = pd.read_csv(a.aggregates) if a.aggregates else None
    try:
        summary, artifact = run(pts, agg, a.source_name, a.source_type, a.coverage_mode, covered, a.time_column, a.allow_synthetic)
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    paths = save_outputs(summary, artifact, Path(a.model_dir), Path(a.report_dir))

    if artifact is not None:
        from ml.src.predict import predict_cell_risk, write_sample_prediction
        sample = write_sample_prediction(paths["model"], Path(a.report_dir) / "sample_prediction.json")
        paths["sample"] = sample

    print(json.dumps({"status": summary["status"], "model_version": summary.get("model_version"),
                      "is_synthetic": summary.get("is_synthetic"),
                      "test_macro_f1": summary.get("test", {}).get("macro_f1"),
                      "recommended_for_ml_mode": summary.get("recommended_for_ml_mode"),
                      "reasons": summary.get("reasons"), "outputs": paths}, indent=2))
    return 0 if summary["status"] == "TRAINED" else 2


if __name__ == "__main__":
    sys.exit(main())
