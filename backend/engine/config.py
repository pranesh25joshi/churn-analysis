"""Pure-Python config normalization and deterministic artifact keys.

Kept free of pandas/sklearn imports so request validation and precomputed
artifact lookups stay lightweight in production.
"""
from __future__ import annotations

import hashlib
import json

from .data import ENGINEERED_FEATURES, STRATEGIES
from .meta import ARENA_MODELS

MODEL_META = {m["id"]: m for m in ARENA_MODELS}
MODEL_IDS = [m["id"] for m in ARENA_MODELS]
RATIO_IDS = list(ENGINEERED_FEATURES.keys())

# Bump when the pipeline/preprocessing definition changes so old artifacts are
# not reused. Data changes are handled by regenerating the precomputed bundle.
ARTIFACT_VERSION = "precomputed-v1"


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
    digest = json.dumps(cfg, sort_keys=True) + "|" + ARTIFACT_VERSION
    return f"{readable}__{hashlib.sha1(digest.encode()).hexdigest()[:8]}"
