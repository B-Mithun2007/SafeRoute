"""SafeRoute-AI grid-cell x time-band safety model (contract: grid_cell_time_band_v1).

Independent of the backend: nothing here imports from ``backend/``.
Entry points:
  python -m ml.src.train      -> preprocess, build features, train/evaluate CART
  ml.src.predict.predict_cell_risk(cells, time_band)
"""

__all__ = ["config", "grid", "time_bands", "preprocessing", "features", "train", "evaluate", "predict"]
