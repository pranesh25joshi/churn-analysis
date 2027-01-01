"""Offline precomputation for the hosted Churn Lab demo.

Run from the ``backend`` directory (with the training requirements installed):

    python precompute.py

Writes tracked, read-only artifacts under ``backend/artifacts/precomputed``:
static analysis JSON, experiment/evaluation payloads, and compressed predictor
pipelines for the configurations the frontend loads. The production server
only reads these files; it never reads the CSVs, fits models, or runs EDA.
"""
from __future__ import annotations

import gc
import json
import os
import shutil
import sys
import time
from pathlib import Path

# Offline generation may use multiple CPU cores; the served API never trains.
os.environ.setdefault("CHURN_TRAIN_N_JOBS", "-1")

from engine import analysis, data, modeling  # noqa: E402
from engine.cache import MODELS_DIR  # noqa: E402
from engine.config import MODEL_IDS, RATIO_IDS, config_key, normalize_config  # noqa: E402

PRECOMPUTED_DIR = Path(__file__).resolve().parent / "artifacts" / "precomputed"
EXPERIMENTS_DIR = PRECOMPUTED_DIR / "experiments"
EVALUATIONS_DIR = PRECOMPUTED_DIR / "evaluations"
MODELS_DIR_OUT = PRECOMPUTED_DIR / "models"

ALL_RATIOS = list(RATIO_IDS)


def write_json(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    tmp.replace(path)


def make_cfg(strategy: str, model: str, features: list[str], bin_numeric: bool) -> dict:
    return normalize_config(
        {
            "strategy": strategy,
            "model": model,
            "features": features,
            "bin_numeric": bin_numeric,
        }
    )


def build_plan():
    run_cfgs: list[dict] = []
    eval_cfgs: list[dict] = []
    predict_cfgs: list[dict] = []

    # Default "all ratios" setup with both bins settings for every model and
    # strategy (lab hero/Arena defaults + Article race chapter).
    for strategy in data.STRATEGIES:
        for bin_numeric in (False, True):
            for model in MODEL_IDS:
                run_cfgs.append(make_cfg(strategy, model, ALL_RATIOS, bin_numeric))

    # Raw-column baselines used by the Article feature chapter.
    for bin_numeric in (False, True):
        run_cfgs.append(make_cfg("clean_cohort", "logreg", [], bin_numeric))

    # Evaluations used by the Lab hero cards, CostTest, and Article.
    for model in MODEL_IDS:
        eval_cfgs.append(make_cfg("clean_cohort", model, ALL_RATIOS, False))
    eval_cfgs.append(make_cfg("clean_cohort", "logreg", ALL_RATIOS, True))
    eval_cfgs.append(make_cfg("original_split", "logreg", ALL_RATIOS, True))

    # Predictor pipelines used by the Live Predictor / PredictTest.
    for model in MODEL_IDS:
        predict_cfgs.append(make_cfg("clean_cohort", model, ALL_RATIOS, False))

    # De-duplicate while preserving order.
    def unique(cfgs):
        seen = set()
        out = []
        for cfg in cfgs:
            key = config_key(cfg)
            if key not in seen:
                seen.add(key)
                out.append(cfg)
        return out

    return unique(run_cfgs), unique(eval_cfgs), unique(predict_cfgs)


def clear_data_caches(status: str = "") -> None:
    data.load_raw.cache_clear()
    data.load_clean.cache_clear()
    data.get_split.cache_clear()
    data.reference_customer.cache_clear()
    data.feature_ranges.cache_clear()
    modeling._PIPE_CACHE.clear()
    modeling._EVAL_CACHE.clear()
    gc.collect()
    if status:
        print(f"  cleared caches ({status})", flush=True)


def main() -> int:
    t_start = time.perf_counter()
    PRECOMPUTED_DIR.mkdir(parents=True, exist_ok=True)
    for d in (EXPERIMENTS_DIR, EVALUATIONS_DIR, MODELS_DIR_OUT):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True, exist_ok=True)

    print("1/5 analysis + meta artifacts", flush=True)
    write_json(PRECOMPUTED_DIR / "overview.json", analysis.overview())
    write_json(PRECOMPUTED_DIR / "eda.json", analysis.eda())
    write_json(PRECOMPUTED_DIR / "drift.json", analysis.drift())
    ranges = {}
    references = {}
    for strategy in data.STRATEGIES:
        ranges[strategy] = data.feature_ranges(strategy)
        references[strategy] = data.reference_customer(strategy)
    write_json(PRECOMPUTED_DIR / "meta.json", {"ranges": ranges, "references": references})
    clear_data_caches("after analysis")

    run_cfgs, eval_cfgs, predict_cfgs = build_plan()
    eval_by_key = {config_key(c): c for c in eval_cfgs}
    predict_keys = {config_key(c) for c in predict_cfgs}
    print(
        f"plan: {len(run_cfgs)} experiments, {len(eval_cfgs)} evaluations, "
        f"{len(predict_cfgs)} prediction models",
        flush=True,
    )

    by_strategy: dict[str, list[dict]] = {}
    for cfg in run_cfgs:
        by_strategy.setdefault(cfg["strategy"], []).append(cfg)

    done = 0
    total = len(run_cfgs) + len(eval_cfgs)
    for strategy in data.STRATEGIES:
        cfgs = by_strategy.get(strategy, [])
        if not cfgs:
            continue
        print(f"\n2/5 strategy={strategy}: {len(cfgs)} experiments", flush=True)
        for i, cfg in enumerate(cfgs, 1):
            key = config_key(cfg)
            t0 = time.perf_counter()
            run = modeling.run_experiment(cfg)
            write_json(EXPERIMENTS_DIR / f"{key}.json", run)
            if key in predict_keys:
                src = MODELS_DIR / f"{key}.joblib"
                if not src.is_file():
                    print(f"ERROR: missing model artifact {src}", flush=True)
                    return 1
                shutil.copyfile(src, MODELS_DIR_OUT / f"{key}.joblib")
            done += 1
            elapsed = time.perf_counter() - t0
            if i == 1 or i % 5 == 0 or i == len(cfgs) or elapsed > 10:
                print(
                    f"  [{done}/{total}] {cfg['strategy']} {cfg['model']} "
                    f"{len(cfg['features'])} ratios bins={cfg['bin_numeric']} {elapsed:.1f}s",
                    flush=True,
                )
            if key in eval_by_key:
                t1 = time.perf_counter()
                ev = modeling.evaluate(cfg)
                write_json(EVALUATIONS_DIR / f"{key}.json", ev)
                done += 1
                print(f"  eval {key} {time.perf_counter() - t1:.1f}s", flush=True)
                modeling._PIPE_CACHE.clear()
                modeling._EVAL_CACHE.clear()
            if i % 10 == 0:
                gc.collect()
        clear_data_caches(f"after {strategy}")
        print(
            f"strategy={strategy} finished in {time.perf_counter() - t_start:.1f}s total",
            flush=True,
        )

    write_json(
        PRECOMPUTED_DIR / "manifest.json",
        {
            "experiments": len(list(EXPERIMENTS_DIR.glob("*.json"))),
            "evaluations": len(list(EVALUATIONS_DIR.glob("*.json"))),
            "models": len(list(MODELS_DIR_OUT.glob("*.joblib"))),
        },
    )
    print(
        f"\nDone in {time.perf_counter() - t_start:.1f}s: "
        f"{len(list(EXPERIMENTS_DIR.glob('*.json')))} experiments, "
        f"{len(list(EVALUATIONS_DIR.glob('*.json')))} evaluations, "
        f"{len(list(MODELS_DIR_OUT.glob('*.joblib')))} models",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
