"""Loading the churn CSVs and building the three dataset strategies.

The two files that ship with this project are NOT an i.i.d. train/test split:

* ``customer_churn_dataset-training-master.csv`` (440,833 rows) follows hard
  synthetic rules (e.g. every "Monthly" contract churns).
* ``customer_churn_dataset-testing-master.csv`` (64,374 rows) follows softer,
  probabilistic rules.

How you combine them is a modelling decision, so the engine exposes all three
options instead of hiding the choice:

``clean_cohort``    train on testing-master.csv only (stratified 80/20 split)
``original_split``  train on training-master.csv, validate on testing-master.csv
``merged``          concatenate both files, then stratified 80/20 split
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import pandas as pd

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
TRAIN_PATH = DATA_DIR / "customer_churn_dataset-training-master.csv"
TEST_PATH = DATA_DIR / "customer_churn_dataset-testing-master.csv"

TARGET = "Churn"
ID_COLUMN = "CustomerID"

RAW_NUMERIC = [
    "Age",
    "Tenure",
    "Usage Frequency",
    "Support Calls",
    "Payment Delay",
    "Total Spend",
    "Last Interaction",
]
RAW_CATEGORICAL = ["Gender", "Subscription Type", "Contract Length"]
RAW_FEATURES = RAW_NUMERIC + RAW_CATEGORICAL

# Columns fed to the optional binning branch.  These are the features that
# showed flat-then-cliff behaviour in the EDA.
BIN_SOURCE_FEATURES = [
    "Age",
    "Support Calls",
    "Payment Delay",
    "Total Spend",
    "Tenure",
    "Usage Frequency",
]

ENGINEERED_FEATURES = {
    "spend_per_month": "Total Spend / Tenure",
    "support_calls_per_month": "Support Calls / Tenure",
    "delay_per_usage": "Payment Delay / Usage Frequency",
}

STRATEGIES = ("clean_cohort", "original_split", "merged")

# Number of stratified CV folds used for the arena.  The clean cohort is small
# enough for 5-fold CV; the other two protocols evaluate on their holdout
# instead (repeated CV on 400k+ rows is too slow for an interactive lab).
CV_FOLDS = {"clean_cohort": 5, "original_split": 0, "merged": 0}

RANDOM_STATE = 42
TEST_SIZE = 0.2


def _stat(path: Path) -> str:
    st = path.stat()
    return f"{path.name}:{st.st_size}:{st.st_mtime_ns}"


@lru_cache(maxsize=1)
def data_fingerprint() -> str:
    return "|".join([_stat(TRAIN_PATH), _stat(TEST_PATH)])


@lru_cache(maxsize=1)
def load_raw() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return (train_raw, test_raw) exactly as they appear on disk."""
    import pandas as pd

    train = pd.read_csv(TRAIN_PATH)
    test = pd.read_csv(TEST_PATH)
    return train, test


@lru_cache(maxsize=1)
def load_clean() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Drop the single fully-empty training row and normalise the target."""
    train_raw, test_raw = load_raw()
    # `DataFrame` methods are used below; pandas is imported by load_raw.
    train = train_raw.dropna(how="all").reset_index(drop=True).copy()
    test = test_raw.dropna(how="all").reset_index(drop=True).copy()
    train[TARGET] = train[TARGET].astype(int)
    test[TARGET] = test[TARGET].astype(int)
    return train, test


@dataclass(frozen=True)
class SplitData:
    strategy: str
    X_train: pd.DataFrame
    y_train: pd.Series
    X_holdout: pd.DataFrame
    y_holdout: pd.Series
    cv_folds: int
    train_label: str
    holdout_label: str
    rows_total: int
    notes: str


def _xy(frame: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    return frame[RAW_FEATURES].copy(), frame[TARGET].astype(int).copy()


@lru_cache(maxsize=4)
def get_split(strategy: str) -> SplitData:
    import pandas as pd
    from sklearn.model_selection import train_test_split

    if strategy not in STRATEGIES:
        raise ValueError(f"Unknown strategy: {strategy!r}")
    train, test = load_clean()

    if strategy == "clean_cohort":
        X, y = _xy(test)
        X_tr, X_ho, y_tr, y_ho = train_test_split(
            X, y, test_size=TEST_SIZE, stratify=y, random_state=RANDOM_STATE
        )
        return SplitData(
            strategy=strategy,
            X_train=X_tr.reset_index(drop=True),
            y_train=y_tr.reset_index(drop=True),
            X_holdout=X_ho.reset_index(drop=True),
            y_holdout=y_ho.reset_index(drop=True),
            cv_folds=CV_FOLDS[strategy],
            train_label="80% of testing-master.csv",
            holdout_label="held-out 20% of testing-master.csv",
            rows_total=len(test),
            notes=(
                "One consistent rulebook. 80/20 stratified split; the holdout is "
                "not touched until the evaluation stages."
            ),
        )

    if strategy == "original_split":
        X_tr, y_tr = _xy(train)
        X_ho, y_ho = _xy(test)
        return SplitData(
            strategy=strategy,
            X_train=X_tr,
            y_train=y_tr,
            X_holdout=X_ho,
            y_holdout=y_ho,
            cv_folds=0,
            train_label="training-master.csv (440,832 rows)",
            holdout_label="testing-master.csv as given (64,374 rows)",
            rows_total=len(train) + len(test),
            notes=(
                "The honest benchmark: fit on the training file, evaluate on the "
                "given test file. Expect a train/test crash caused by concept drift."
            ),
        )

    # merged
    merged = pd.concat([train, test], ignore_index=True)
    X, y = _xy(merged)
    X_tr, X_ho, y_tr, y_ho = train_test_split(
        X, y, test_size=TEST_SIZE, stratify=y, random_state=RANDOM_STATE
    )
    return SplitData(
        strategy=strategy,
        X_train=X_tr.reset_index(drop=True),
        y_train=y_tr.reset_index(drop=True),
        X_holdout=X_ho.reset_index(drop=True),
        y_holdout=y_ho.reset_index(drop=True),
        cv_folds=CV_FOLDS[strategy],
        train_label="80% of merged files",
        holdout_label="held-out 20% of merged files",
        rows_total=len(merged),
        notes=(
            "Both rulebooks mixed together (87% from the training file). Identical-"
            "looking customers can carry opposite labels, so scores are inflated."
        ),
    )


@lru_cache(maxsize=4)
def reference_customer(strategy: str) -> dict:
    """A 'typical customer' (median for numbers, mode for categories)."""
    split = get_split(strategy)
    ref: dict = {}
    for col in RAW_NUMERIC:
        ref[col] = float(split.X_train[col].median())
    for col in RAW_CATEGORICAL:
        ref[col] = str(split.X_train[col].mode().iloc[0])
    return ref


@lru_cache(maxsize=4)
def feature_ranges(strategy: str) -> dict:
    split = get_split(strategy)
    out: dict = {}
    for col in RAW_NUMERIC:
        s = split.X_train[col]
        out[col] = {"min": float(s.min()), "max": float(s.max()), "median": float(s.median())}
    return out
