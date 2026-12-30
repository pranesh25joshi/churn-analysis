"""Live inspection of the two churn CSVs: overview, EDA curves and drift checks."""
from __future__ import annotations

import math
import warnings

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from . import cache
from .data import (
    ID_COLUMN,
    RAW_CATEGORICAL,
    RAW_FEATURES,
    RAW_NUMERIC,
    TARGET,
    data_fingerprint,
    load_clean,
    load_raw,
)
from .meta import BIN_EDGES

CATEGORY_ORDER = {
    "Gender": ["Female", "Male"],
    "Subscription Type": ["Basic", "Standard", "Premium"],
    "Contract Length": ["Monthly", "Quarterly", "Annual"],
}


def _r(value, digits: int = 4):
    """Round a number for JSON; map NaN/inf to None."""
    if value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return value
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, digits)


def _dtype_kind(series: pd.Series) -> str:
    return "number" if pd.api.types.is_numeric_dtype(series) else "text"


def _file_overview(raw: pd.DataFrame, clean: pd.DataFrame) -> dict:
    columns = []
    for col in raw.columns:
        s_raw = raw[col]
        s = clean[col]
        info: dict = {
            "name": col,
            "dtype": _dtype_kind(s),
            "missing": int(s_raw.isna().sum()),
            "unique": int(s.nunique()),
        }
        if info["dtype"] == "number":
            info.update(
                {
                    "min": _r(s.min(), 4),
                    "max": _r(s.max(), 4),
                    "mean": _r(s.mean(), 3),
                    "median": _r(s.median(), 3),
                }
            )
            # integer-looking numeric columns make nicer copy
            if float(s.min()).is_integer() and float(s.max()).is_integer():
                info["integer"] = True
        else:
            counts = s.value_counts(normalize=True)
            info["top"] = [
                {"value": str(k), "share": _r(v, 4)} for k, v in counts.head(4).items()
            ]
        columns.append(info)

    churn_counts = clean[TARGET].value_counts().to_dict()
    return {
        "rows": int(len(raw)),
        "cols": int(raw.shape[1]),
        "blankRows": int(raw.isna().all(axis=1).sum()),
        "missingTotal": int(raw.isna().sum().sum()),
        "duplicateRows": int(raw.drop(columns=[ID_COLUMN]).duplicated().sum()),
        "duplicateRowsClean": int(clean.drop(columns=[ID_COLUMN]).duplicated().sum()),
        "churn": {
            "stayed": int(churn_counts.get(0, 0)),
            "churned": int(churn_counts.get(1, 0)),
            "rate": _r(clean[TARGET].mean(), 4),
        },
        "columns": columns,
    }


def overview() -> dict:
    fp = data_fingerprint()
    cached = cache.read_cache("overview", fp)
    if cached is not None:
        return cached
    train_raw, test_raw = load_raw()
    train_clean, test_clean = load_clean()
    sample = test_raw.head(5).to_dict(orient="records")
    sample = [
        {k: (float(v) if isinstance(v, (np.floating, float)) else v) for k, v in row.items()}
        for row in sample
    ]
    payload = {
        "files": {
            "train": _file_overview(train_raw, train_clean),
            "test": _file_overview(test_raw, test_clean),
        },
        "sample": sample,
        "rowCounts": {"train": int(len(train_raw)), "test": int(len(test_raw))},
    }
    cache.write_cache("overview", fp, payload)
    return payload


# ---------------------------------------------------------------------------
# EDA
# ---------------------------------------------------------------------------
def _bin_labels(edges: list[int]) -> list[str]:
    labels = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        lo_disp = lo + 1
        labels.append(str(hi) if lo_disp == hi else f"{lo_disp}–{hi}")
    return labels


def _curve(df: pd.DataFrame, col: str, edges: list[int]) -> list[dict]:
    binned = pd.cut(df[col], bins=edges, include_lowest=True)
    grouped = df.groupby(binned, observed=False)[TARGET].agg(["count", "mean"])
    return [
        {"count": int(c), "rate": _r(m, 4)}
        for c, m in zip(grouped["count"].tolist(), grouped["mean"].tolist())
    ]


def _histogram(series: pd.Series, lo: float, hi: float, bins: int = 12) -> list[int]:
    counts, _ = np.histogram(series.to_numpy(dtype=float), bins=bins, range=(lo, hi))
    return [int(c) for c in counts]


def eda() -> dict:
    fp = data_fingerprint()
    cached = cache.read_cache("eda", fp)
    if cached is not None:
        return cached
    train, test = load_clean()

    numeric = []
    for col in RAW_NUMERIC:
        edges = BIN_EDGES[col]
        labels = _bin_labels(edges)
        train_curve = _curve(train, col, edges)
        test_curve = _curve(test, col, edges)
        lo = float(min(train[col].min(), test[col].min()))
        hi = float(max(train[col].max(), test[col].max()))
        if col in ("Support Calls", "Payment Delay", "Last Interaction"):
            lo = max(0.0, lo - 0.001)
        centers = [round((a + b) / 2, 2) for a, b in zip(np.linspace(lo, hi, 13)[:-1], np.linspace(lo, hi, 13)[1:])]
        numeric.append(
            {
                "feature": col,
                "labels": labels,
                "edges": edges,
                "train": train_curve,
                "test": test_curve,
                "hist": {
                    "centers": centers,
                    "train": _histogram(train[col], lo, hi),
                    "test": _histogram(test[col], lo, hi),
                },
                "corr": {
                    "train": _r(train[col].corr(train[TARGET]), 3),
                    "test": _r(test[col].corr(test[TARGET]), 3),
                },
            }
        )

    categorical = []
    for col in RAW_CATEGORICAL:
        rows = []
        for value in CATEGORY_ORDER[col]:
            tr_mask = train[col] == value
            te_mask = test[col] == value
            rows.append(
                {
                    "value": value,
                    "trainShare": _r(tr_mask.mean(), 4),
                    "testShare": _r(te_mask.mean(), 4),
                    "trainRate": _r(train.loc[tr_mask, TARGET].mean(), 4),
                    "testRate": _r(test.loc[te_mask, TARGET].mean(), 4),
                    "trainCount": int(tr_mask.sum()),
                    "testCount": int(te_mask.sum()),
                }
            )
        categorical.append({"feature": col, "rows": rows})

    rules = _drift_rules(train, test)

    payload = {
        "numeric": numeric,
        "categorical": categorical,
        "rules": rules,
        "size": {
            "trainRows": int(len(train)),
            "testRows": int(len(test)),
            "rawFeatures": len(RAW_FEATURES),
            "numericFeatures": len(RAW_NUMERIC),
            "categoricalFeatures": len(RAW_CATEGORICAL),
            "trainMissingAfterClean": int(train.isna().sum().sum()),
            "testMissingAfterClean": int(test.isna().sum().sum()),
            "trainChurnRate": _r(train[TARGET].mean(), 4),
            "testChurnRate": _r(test[TARGET].mean(), 4),
        },
    }
    cache.write_cache("eda", fp, payload)
    return payload


def _drift_rules(train: pd.DataFrame, test: pd.DataFrame) -> list[dict]:
    masks = [
        ("Contract is Monthly", lambda d: d["Contract Length"] == "Monthly"),
        ("Age over 50", lambda d: d["Age"] > 50),
        ("Total Spend under 500", lambda d: d["Total Spend"] < 500),
        ("Payment Delay over 20 days", lambda d: d["Payment Delay"] > 20),
        ("5 or more Support Calls", lambda d: d["Support Calls"] >= 5),
        ("Tenure over 24 months", lambda d: d["Tenure"] > 24),
        ("Usage Frequency 10 or less", lambda d: d["Usage Frequency"] <= 10),
    ]
    out = []
    for label, fn in masks:
        tr_mask = fn(train)
        te_mask = fn(test)
        out.append(
            {
                "rule": label,
                "train": {"n": int(tr_mask.sum()), "rate": _r(train.loc[tr_mask, TARGET].mean(), 4)},
                "test": {"n": int(te_mask.sum()), "rate": _r(test.loc[te_mask, TARGET].mean(), 4)},
            }
        )
    return out


# ---------------------------------------------------------------------------
# Trust check: adversarial validation
# ---------------------------------------------------------------------------
def drift() -> dict:
    fp = data_fingerprint()
    cached = cache.read_cache("drift", fp)
    if cached is not None:
        return cached

    train, test = load_clean()
    cols = RAW_FEATURES

    n_sample = min(50000, len(train) + len(test))
    flag_tr = train[cols].copy()
    flag_tr["_is_test"] = 0
    flag_te = test[cols].copy()
    flag_te["_is_test"] = 1
    combined = pd.concat([flag_tr, flag_te], ignore_index=True)
    combined = combined.sample(n=n_sample, random_state=42).reset_index(drop=True)

    X = combined[cols]
    y = combined["_is_test"].astype(int)

    pre = ColumnTransformer(
        [
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), RAW_CATEGORICAL),
        ],
        remainder="passthrough",
    )
    clf = Pipeline(
        [
            ("pre", pre),
            (
                "clf",
                HistGradientBoostingClassifier(
                    max_iter=120, learning_rate=0.10, early_stopping=True, random_state=42
                ),
            ),
        ]
    )

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        scores = cross_val_score(clf, X, y, cv=3, scoring="roc_auc", n_jobs=1)

    merged = pd.concat([train, test], ignore_index=True)
    payload = {
        "adversarial": {
            "auc": _r(float(scores.mean()), 4),
            "folds": [_r(float(s), 4) for s in scores],
            "n": int(n_sample),
            "model": "HistGradientBoostingClassifier · 3-fold CV · target = which CSV the row came from",
        },
        "merged": {
            "rows": int(len(merged)),
            "trainShare": _r(len(train) / len(merged), 4),
            "testShare": _r(len(test) / len(merged), 4),
            "monthly": {
                "train": _r(train.loc[train["Contract Length"] == "Monthly", TARGET].mean(), 4),
                "test": _r(test.loc[test["Contract Length"] == "Monthly", TARGET].mean(), 4),
                "merged": _r(merged.loc[merged["Contract Length"] == "Monthly", TARGET].mean(), 4),
                "mergedN": int((merged["Contract Length"] == "Monthly").sum()),
            },
        },
    }
    cache.write_cache("drift", fp, payload)
    return payload
