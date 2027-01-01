"""Lightweight inference path used by the API in production.

Only the fitted pipeline and precomputed reference customer are loaded; no CSV
data, training code, or analysis code is touched.
"""
from __future__ import annotations

import math
import threading
from collections import OrderedDict
from typing import Any

import joblib
from sklearn.base import BaseEstimator, TransformerMixin

from . import precomputed
from .config import MODEL_META, config_key, normalize_config
from .data import RAW_FEATURES

_PIPE_CACHE: "OrderedDict[str, Any]" = OrderedDict()
_PIPE_CACHE_MAX = 1
_PIPE_GUARD = threading.Lock()


class FeatureEngineer(BaseEstimator, TransformerMixin):
    """Adds domain ratios that the raw CSV does not contain.

    Lives here (rather than in the training module) so unpickling a served
    pipeline does not pull in the training-only dependencies.
    """

    def __init__(self, ratios: tuple[str, ...] = ()):
        self.ratios = tuple(ratios)

    def fit(self, X, y=None):
        return self

    def transform(self, X):
        X = X.copy()
        if "spend_per_month" in self.ratios:
            X["spend_per_month"] = X["Total Spend"] / X["Tenure"]
        if "support_calls_per_month" in self.ratios:
            X["support_calls_per_month"] = X["Support Calls"] / X["Tenure"]
        if "delay_per_usage" in self.ratios:
            X["delay_per_usage"] = X["Payment Delay"] / X["Usage Frequency"]
        return X


def _load_pipeline(key: str):
    with _PIPE_GUARD:
        pipe = _PIPE_CACHE.get(key)
        if pipe is not None:
            _PIPE_CACHE.move_to_end(key)
            return pipe
    path = precomputed.model_path(key)
    pipe = joblib.load(path)
    with _PIPE_GUARD:
        _PIPE_CACHE[key] = pipe
        while len(_PIPE_CACHE) > _PIPE_CACHE_MAX:
            _PIPE_CACHE.popitem(last=False)
    return pipe


def _round(value: float | None, digits: int = 6) -> float | None:
    if value is None:
        return None
    f = float(value)
    if not math.isfinite(f):
        return None
    return round(f, digits)


def _predict_one(pipe, row: dict) -> float:
    import pandas as pd
    import warnings

    frame = pd.DataFrame([{col: row[col] for col in RAW_FEATURES}], columns=RAW_FEATURES)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return float(pipe.predict_proba(frame)[0, 1])


def predict_customer(payload: dict) -> dict:
    cfg = normalize_config(payload)
    key = config_key(cfg)
    pipe = _load_pipeline(key)

    row = {col: payload[col] for col in RAW_FEATURES}
    probability = _predict_one(pipe, row)

    ref = precomputed.meta()["references"][cfg["strategy"]]
    baseline_probability = _predict_one(pipe, ref)

    contributions = []
    for col in RAW_FEATURES:
        alt = dict(row)
        alt[col] = ref[col]
        alt_prob = _predict_one(pipe, alt)
        contributions.append(
            {
                "feature": col,
                "value": row[col],
                "reference": ref[col],
                "delta": _round(probability - alt_prob, 4) or 0.0,
            }
        )
    contributions.sort(key=lambda c: -abs(c["delta"]))

    meta = MODEL_META[cfg["model"]]
    threshold = float(payload.get("threshold", 0.5))
    return {
        "probability": _round(probability, 4),
        "percent": _round(probability * 100, 1),
        "flagged": bool(probability >= threshold),
        "threshold": threshold,
        "baselineProbability": _round(baseline_probability, 4),
        "contributions": contributions,
        "reference": {k: (float(v) if isinstance(v, (int, float)) else str(v)) for k, v in ref.items()},
        "model": {k: meta[k] for k in ("id", "name", "short", "family", "role")},
        "config": cfg,
    }
