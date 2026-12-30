"""Pipelines, experiment runs, evaluation and explanation.

Everything the lab learns about models comes from this module.  Each candidate
is one scikit-learn ``Pipeline``:

    FeatureEngineer  ->  ColumnTransformer            ->  classifier
    (optional ratios)    (scale | one-hot | bins)

Keeping preprocessing inside the pipeline is what makes cross-validation
honest: scalers and encoders are re-fit on each training fold, never on the
validation fold.
"""
from __future__ import annotations

import json
import threading
import time
import warnings
from collections import OrderedDict
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin, clone
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    f1_score,
    log_loss,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import StratifiedKFold, cross_validate
from sklearn.naive_bayes import GaussianNB
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import KBinsDiscretizer, OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier
from xgboost import XGBClassifier

from . import cache
from .data import (
    BIN_SOURCE_FEATURES,
    ENGINEERED_FEATURES,
    RAW_CATEGORICAL,
    RAW_FEATURES,
    RAW_NUMERIC,
    RANDOM_STATE,
    STRATEGIES,
    data_fingerprint,
    get_split,
    reference_customer,
)
from .meta import ARENA_MODELS

MODEL_META = {m["id"]: m for m in ARENA_MODELS}
MODEL_IDS = [m["id"] for m in ARENA_MODELS]
RATIO_IDS = list(ENGINEERED_FEATURES.keys())
SCORING = {
    "roc_auc": "roc_auc",
    "f1": "f1",
    "recall": "recall",
    "precision": "precision",
    "accuracy": "accuracy",
}


# ---------------------------------------------------------------------------
# Feature engineering Transformer
# ---------------------------------------------------------------------------
class FeatureEngineer(BaseEstimator, TransformerMixin):
    """Adds domain ratios that the raw CSV does not contain.

    Kept deliberately dependency-free so the fitted pipeline can be pickled
    and loaded by the API without extra packages.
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


def make_estimator(model_id: str) -> Any:
    if model_id == "logreg":
        return LogisticRegression(max_iter=1000, random_state=RANDOM_STATE)
    if model_id == "gaussian_nb":
        return GaussianNB()
    if model_id == "decision_tree":
        return DecisionTreeClassifier(max_depth=5, min_samples_leaf=50, random_state=RANDOM_STATE)
    if model_id == "random_forest":
        return RandomForestClassifier(
            n_estimators=80, min_samples_leaf=10, n_jobs=-1, random_state=RANDOM_STATE
        )
    if model_id == "hist_gb":
        return HistGradientBoostingClassifier(
            max_iter=120,
            learning_rate=0.10,
            early_stopping=True,
            random_state=RANDOM_STATE,
        )
    if model_id == "xgboost":
        return XGBClassifier(
            n_estimators=150,
            learning_rate=0.10,
            max_depth=6,
            subsample=0.8,
            colsample_bytree=0.8,
            tree_method="hist",
            eval_metric="logloss",
            n_jobs=-1,
            random_state=RANDOM_STATE,
        )
    raise ValueError(f"Unknown model: {model_id!r}")


def build_pipeline(model_id: str, ratios: list[str] | tuple[str, ...], bin_numeric: bool) -> Pipeline:
    ratios = tuple(ratios)
    numeric_cols = RAW_NUMERIC + list(ratios)
    transformers: list[tuple] = [("num", StandardScaler(), numeric_cols)]
    if bin_numeric:
        transformers.append(
            (
                "bins",
                # KBinsDiscretizer's one-hot output is sparse. Left alone, the sparse
                # bin block would make ColumnTransformer return a sparse matrix, which
                # HistGradientBoosting rejects with a TypeError.
                KBinsDiscretizer(n_bins=10, encode="onehot", strategy="quantile"),
                BIN_SOURCE_FEATURES,
            )
        )
    transformers.append(
        ("cat", OneHotEncoder(handle_unknown="ignore", drop="first", sparse_output=False), RAW_CATEGORICAL)
    )
    # sparse_threshold=0 forces a dense matrix even when bins are on. The extra
    # memory during fit is a few hundred MB; the payoff is one pipeline that works
    # with every classifier (HistGradientBoosting requires dense input).
    pre = ColumnTransformer(transformers, sparse_threshold=0.0)
    return Pipeline(
        [
            ("fe", FeatureEngineer(ratios)),
            ("pre", pre),
            ("clf", make_estimator(model_id)),
        ]
    )


# ---------------------------------------------------------------------------
# Config handling
# ---------------------------------------------------------------------------
def normalize_config(config: dict) -> dict:
    strategy = config.get("strategy", "clean_cohort")
    model = config.get("model", "hist_gb")
    if strategy not in STRATEGIES:
        raise ValueError(f"Unknown strategy: {strategy!r}. Expected one of {STRATEGIES}.")
    if model not in MODEL_IDS:
        raise ValueError(f"Unknown model: {model!r}. Expected one of {MODEL_IDS}.")
    requested = config.get("features") or []
    ratios = [r for r in RATIO_IDS if r in set(requested)]
    unknown = [r for r in requested if r not in RATIO_IDS]
    if unknown:
        raise ValueError(f"Unknown engineered feature(s): {unknown}. Expected a subset of {RATIO_IDS}.")
    return {
        "strategy": strategy,
        "model": model,
        "features": ratios,
        "bin_numeric": bool(config.get("bin_numeric", False)),
    }


def config_key(cfg: dict) -> str:
    readable = f"{cfg['strategy']}__{cfg['model']}__" + ("+".join(cfg["features"]) or "raw")
    if cfg["bin_numeric"]:
        readable += "__bins"
    digest = json.dumps(cfg, sort_keys=True) + "|" + data_fingerprint()
    if cfg["bin_numeric"]:
        # Bump when the binning preprocessing changes so old cached fits are not reused.
        digest += "|bins-dense-v1"
    import hashlib

    return f"{readable}__{hashlib.sha1(digest.encode()).hexdigest()[:8]}"


_LOCKS: dict[str, threading.Lock] = {}
_LOCKS_GUARD = threading.Lock()


def _lock_for(key: str) -> threading.Lock:
    with _LOCKS_GUARD:
        lock = _LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _LOCKS[key] = lock
        return lock


def _model_path(key: str):
    return cache.MODELS_DIR / f"{key}.joblib"


_PIPE_CACHE: "OrderedDict[str, Pipeline]" = OrderedDict()
_PIPE_CACHE_MAX = 3
_EVAL_CACHE: dict[str, dict] = {}
_PIPE_GUARD = threading.Lock()


def _load_pipeline(key: str) -> Pipeline:
    with _PIPE_GUARD:
        pipe = _PIPE_CACHE.get(key)
        if pipe is not None:
            _PIPE_CACHE.move_to_end(key)
            return pipe
    pipe = joblib.load(_model_path(key))
    with _PIPE_GUARD:
        _PIPE_CACHE[key] = pipe
        while len(_PIPE_CACHE) > _PIPE_CACHE_MAX:
            _PIPE_CACHE.popitem(last=False)
    return pipe


def _round(value: float | None, digits: int = 6) -> float | None:
    if value is None:
        return None
    f = float(value)
    if np.isnan(f) or np.isinf(f):
        return None
    return round(f, digits)


def _scores(y_true, prob, threshold: float = 0.5) -> dict:
    y_true = np.asarray(y_true)
    prob = np.asarray(prob)
    pred = (prob >= threshold).astype(int)
    tp = int(((y_true == 1) & (pred == 1)).sum())
    fp = int(((y_true == 0) & (pred == 1)).sum())
    tn = int(((y_true == 0) & (pred == 0)).sum())
    fn = int(((y_true == 1) & (pred == 0)).sum())
    return {
        "roc_auc": _round(roc_auc_score(y_true, prob)),
        "f1": _round(f1_score(y_true, pred, zero_division=0)),
        "recall": _round(recall_score(y_true, pred, zero_division=0)),
        "precision": _round(precision_score(y_true, pred, zero_division=0)),
        "accuracy": _round(accuracy_score(y_true, pred)),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
    }


# ---------------------------------------------------------------------------
# Experiments
# ---------------------------------------------------------------------------
def run_experiment(config: dict, force: bool = False) -> dict:
    cfg = normalize_config(config)
    key = config_key(cfg)
    fp = data_fingerprint()
    lock = _lock_for(key)
    with lock:
        if not force:
            cached = cache.read_cache(f"exp_{key}", fp)
            if cached is not None and _model_path(key).exists():
                out = dict(cached)
                out["cached"] = True
                return out

        payload = _compute_experiment(cfg, key)
        cache.write_cache(f"exp_{key}", fp, payload)
        return payload


def _compute_experiment(cfg: dict, key: str) -> dict:
    split = get_split(cfg["strategy"])
    X, y = split.X_train, split.y_train
    validation: dict

    if split.cv_folds > 0:
        cv = StratifiedKFold(n_splits=split.cv_folds, shuffle=True, random_state=RANDOM_STATE)
        t0 = time.perf_counter()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            cv_res = cross_validate(
                build_pipeline(cfg["model"], cfg["features"], cfg["bin_numeric"]),
                X,
                y,
                cv=cv,
                scoring=SCORING,
                n_jobs=1,
            )
        cv_seconds = time.perf_counter() - t0
        metrics = {}
        for name in SCORING:
            folds = cv_res[f"test_{name}"]
            metrics[name] = {
                "mean": _round(float(np.mean(folds))),
                "std": _round(float(np.std(folds)), 5),
                "folds": [_round(float(v)) for v in folds],
            }
        validation = {
            "kind": "cv",
            "folds": split.cv_folds,
            "label": f"{split.cv_folds}-fold stratified CV",
            "description": f"Metrics averaged over {split.cv_folds} folds of {split.train_label}.",
        }
    else:
        cv_seconds = 0.0
        metrics = None
        validation = {
            "kind": "holdout",
            "folds": 0,
            "label": "Holdout",
            "description": f"Evaluated once on {split.holdout_label}.",
        }

    # Final fit on the whole training pool (also powers evaluation & serving).
    pipe = build_pipeline(cfg["model"], cfg["features"], cfg["bin_numeric"])
    t0 = time.perf_counter()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        pipe.fit(X, y)
    fit_seconds = time.perf_counter() - t0

    train_prob = pipe.predict_proba(X)[:, 1]
    train_scores = _scores(y, train_prob)

    if metrics is None:
        holdout_prob = pipe.predict_proba(split.X_holdout)[:, 1]
        hold_scores = _scores(split.y_holdout, holdout_prob)
        metrics = {
            name: {"mean": hold_scores[name], "std": None, "folds": []} for name in SCORING
        }

    # Single-row inference latency (what a FastAPI request would feel like).
    sample = split.X_holdout.head(min(25, len(split.X_holdout)))
    latencies = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        pipe.predict_proba(sample.iloc[[0]])
        for i in range(len(sample)):
            row = sample.iloc[[i]]
            t0 = time.perf_counter()
            pipe.predict_proba(row)
            latencies.append((time.perf_counter() - t0) * 1000.0)
    latency_ms = float(np.median(latencies))

    # Persist the fitted pipeline and measure artifact size.
    tmp_path = _model_path(key).with_suffix(".joblib.tmp")
    joblib.dump(pipe, tmp_path, compress=0)
    artifact_bytes = tmp_path.stat().st_size
    tmp_path.replace(_model_path(key))

    meta = MODEL_META[cfg["model"]]
    return {
        "key": key,
        "config": cfg,
        "model": {
            "id": meta["id"],
            "name": meta["name"],
            "short": meta["short"],
            "family": meta["family"],
            "role": meta["role"],
        },
        "dataset": {
            "strategy": cfg["strategy"],
            "trainRows": int(len(X)),
            "holdoutRows": int(len(split.X_holdout)),
            "totalRows": int(split.rows_total),
            "trainChurnRate": _round(float(y.mean()), 4),
            "holdoutChurnRate": _round(float(split.y_holdout.mean()), 4),
            "cvSeconds": _round(cv_seconds, 2),
            "fitSeconds": _round(fit_seconds, 2),
            "trainLabel": split.train_label,
            "holdoutLabel": split.holdout_label,
            "notes": split.notes,
        },
        "validation": validation,
        "metrics": metrics,
        "trainMetrics": {k: train_scores[k] for k in SCORING},
        "overfitGap": _round(train_scores["roc_auc"] - metrics["roc_auc"]["mean"]),
        "artifactKB": _round(artifact_bytes / 1024.0, 1),
        "latencyMs": _round(latency_ms, 3),
        "featureColumns": RAW_NUMERIC + list(cfg["features"]) + RAW_CATEGORICAL,
        "cached": False,
    }


# ---------------------------------------------------------------------------
# Evaluation on the untouched holdout
# ---------------------------------------------------------------------------
def _downsample(xs: np.ndarray, ys: np.ndarray, max_points: int = 160):
    if len(xs) <= max_points:
        return [_round(v, 5) for v in xs], [_round(v, 5) for v in ys]
    idx = np.unique(np.linspace(0, len(xs) - 1, max_points).astype(int))
    return [_round(float(xs[i]), 5) for i in idx], [_round(float(ys[i]), 5) for i in idx]


def evaluate(config: dict) -> dict:
    cfg = normalize_config(config)
    key = config_key(cfg)
    fp = data_fingerprint()
    cache_token = f"{key}:{fp}"
    with _PIPE_GUARD:
        if cache_token in _EVAL_CACHE:
            out = dict(_EVAL_CACHE[cache_token])
            out["cached"] = True
            return out

    run = run_experiment(cfg)
    with _lock_for(f"eval:{key}"):
        with _PIPE_GUARD:
            if cache_token in _EVAL_CACHE:
                out = dict(_EVAL_CACHE[cache_token])
                out["cached"] = True
                return out

        split = get_split(cfg["strategy"])
        pipe = _load_pipeline(key)
        X_ho = split.X_holdout
        y_ho = split.y_holdout.to_numpy()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            prob = pipe.predict_proba(X_ho)[:, 1]

        at05 = _scores(y_ho, prob, 0.5)
        extras = {
            "brier": _round(brier_score_loss(y_ho, prob), 5),
            "log_loss": _round(log_loss(y_ho, np.clip(prob, 1e-6, 1 - 1e-6)), 5),
            "pr_auc": _round(average_precision_score(y_ho, prob), 5),
        }

        # ---- threshold sweep ------------------------------------------
        thresholds = np.round(np.arange(0.01, 0.991, 0.01), 2)
        sweep = []
        for t in thresholds:
            pred = prob >= t
            tp = int(np.sum(pred & (y_ho == 1)))
            fp_ = int(np.sum(pred & (y_ho == 0)))
            fn_ = int(np.sum(~pred & (y_ho == 1)))
            tn = int(np.sum(~pred & (y_ho == 0)))
            prec = tp / (tp + fp_) if (tp + fp_) else 0.0
            rec = tp / (tp + fn_) if (tp + fn_) else 0.0
            f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
            acc = (tp + tn) / len(y_ho)
            sweep.append(
                {
                    "t": _round(float(t), 2),
                    "precision": _round(prec, 4),
                    "recall": _round(rec, 4),
                    "f1": _round(f1, 4),
                    "accuracy": _round(acc, 4),
                    "tp": tp,
                    "fp": fp_,
                    "fn": fn_,
                    "tn": tn,
                    "flagged": tp + fp_,
                }
            )

        # ---- curves ------------------------------------------------------
        fpr, tpr, _ = roc_curve(y_ho, prob)
        fpr_d, tpr_d = _downsample(fpr, tpr)
        prec_c, rec_c, _ = precision_recall_curve(y_ho, prob)
        rec_d, prec_d = _downsample(rec_c, prec_c)
        roc = {"fpr": fpr_d, "tpr": tpr_d, "auc": _round(roc_auc_score(y_ho, prob), 5)}
        pr = {
            "recall": rec_d,
            "precision": prec_d,
            "ap": _round(average_precision_score(y_ho, prob), 5),
            "baseline": _round(float(y_ho.mean()), 4),
        }

        # ---- calibration (equal-count deciles) ----------------------------
        order = np.argsort(prob, kind="mergesort")
        calibration = []
        for i, idx in enumerate(np.array_split(order, 10)):
            if len(idx) == 0:
                continue
            calibration.append(
                {
                    "decile": i + 1,
                    "meanPred": _round(float(prob[idx].mean()), 4),
                    "actualRate": _round(float(y_ho[idx].mean()), 4),
                    "count": int(len(idx)),
                    "minPred": _round(float(prob[idx].min()), 4),
                    "maxPred": _round(float(prob[idx].max()), 4),
                }
            )

        # ---- permutation importance (model-agnostic) -----------------------
        rng = np.random.RandomState(RANDOM_STATE)
        n_imp = min(3000, len(X_ho))
        imp_idx = rng.choice(len(X_ho), size=n_imp, replace=False)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            perm = permutation_importance(
                pipe,
                X_ho.iloc[imp_idx],
                y_ho[imp_idx],
                scoring="roc_auc",
                n_repeats=3,
                random_state=RANDOM_STATE,
                n_jobs=1,
            )
        importance = sorted(
            [
                {
                    "feature": col,
                    "importance": _round(float(perm.importances_mean[j]), 5),
                    "std": _round(float(perm.importances_std[j]), 5),
                }
                for j, col in enumerate(X_ho.columns)
            ],
            key=lambda d: -d["importance"],
        )

        # ---- error analysis -------------------------------------------------
        pred = (prob >= 0.5).astype(int)
        idx_all = np.arange(len(y_ho))

        def row_payload(i: int) -> dict:
            row = {"row": int(i)}
            for col in RAW_FEATURES:
                v = X_ho.iloc[i][col]
                row[col] = float(v) if isinstance(v, (np.floating, float, np.integer, int)) and not isinstance(v, bool) else str(v)
            row["actual"] = int(y_ho[i])
            row["probability"] = _round(float(prob[i]), 4)
            return row

        fn_idx = idx_all[(y_ho == 1) & (pred == 0)]
        fp_idx = idx_all[(y_ho == 0) & (pred == 1)]
        fn_sorted = fn_idx[np.argsort(prob[fn_idx])]  # most confident misses first
        fp_sorted = fp_idx[np.argsort(-prob[fp_idx])]  # most confident false alarms first
        top = 15

        groups = {
            "tp": idx_all[(y_ho == 1) & (pred == 1)],
            "fn": fn_idx,
            "fp": fp_idx,
            "tn": idx_all[(y_ho == 0) & (pred == 0)],
        }
        group_summary = {}
        for gname, gidx in groups.items():
            summary: dict[str, Any] = {"count": int(len(gidx))}
            for col in RAW_NUMERIC:
                summary[col] = _round(float(X_ho.iloc[gidx][col].mean()), 2) if len(gidx) else None
            group_summary[gname] = summary

        payload = {
            "key": key,
            "config": cfg,
            "model": run["model"],
            "dataset": run["dataset"],
            "validation": run["validation"],
            "holdout": {
                "rows": int(len(y_ho)),
                "churnRate": _round(float(y_ho.mean()), 4),
                "label": split.holdout_label,
            },
            "metricsAt05": {**at05, **extras},
            "isSaturated": {
                "shareUncertain": _round(float(np.mean((prob > 0.05) & (prob < 0.95))), 4),
                "threshold": 0.02,
            },
            "thresholdSweep": sweep,
            "roc": roc,
            "pr": pr,
            "calibration": calibration,
            "featureImportance": importance,
            "errors": {
                "fnCount": int(len(fn_idx)),
                "fpCount": int(len(fp_idx)),
                "errorCount": int(len(fn_idx) + len(fp_idx)),
                "falseNegatives": [row_payload(int(i)) for i in fn_sorted[:top]],
                "falsePositives": [row_payload(int(i)) for i in fp_sorted[:top]],
                "groupSummary": group_summary,
            },
            "cached": False,
        }
        with _PIPE_GUARD:
            _EVAL_CACHE[cache_token] = payload
        return payload


# ---------------------------------------------------------------------------
# Single-customer scoring + explanation
# ---------------------------------------------------------------------------
def _predict_one(pipe: Pipeline, row: dict) -> float:
    frame = pd.DataFrame([{col: row[col] for col in RAW_FEATURES}], columns=RAW_FEATURES)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return float(pipe.predict_proba(frame)[0, 1])


def predict_customer(payload: dict) -> dict:
    cfg = normalize_config(payload)
    key = config_key(cfg)
    run = run_experiment(cfg)
    pipe = _load_pipeline(key)

    row = {col: payload[col] for col in RAW_FEATURES}
    probability = _predict_one(pipe, row)

    ref = reference_customer(cfg["strategy"])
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

    threshold = float(payload.get("threshold", 0.5))
    return {
        "probability": _round(probability, 4),
        "percent": _round(probability * 100, 1),
        "flagged": bool(probability >= threshold),
        "threshold": threshold,
        "baselineProbability": _round(baseline_probability, 4),
        "contributions": contributions,
        "reference": {k: (float(v) if isinstance(v, (int, float)) else str(v)) for k, v in ref.items()},
        "model": run["model"],
        "config": cfg,
    }
