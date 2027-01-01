"""Read-only access to artifacts generated offline by ``precompute.py``.

The production server never trains models or scans the CSVs: it only reads
these small JSON payloads and compressed model files from disk.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

PRECOMPUTED_DIR = Path(__file__).resolve().parent.parent / "artifacts" / "precomputed"
EXPERIMENTS_DIR = PRECOMPUTED_DIR / "experiments"
EVALUATIONS_DIR = PRECOMPUTED_DIR / "evaluations"
MODELS_DIR = PRECOMPUTED_DIR / "models"


class MissingArtifactError(FileNotFoundError):
    """Raised when a requested configuration was not included offline."""


def _read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _optional_json(path: Path, label: str) -> Any:
    try:
        return _read_json(path)
    except FileNotFoundError as exc:
        raise MissingArtifactError(
            f"{label} is not included in the hosted inference-only demo."
        ) from exc


@lru_cache(maxsize=8)
def analysis(name: str) -> Any:
    return _optional_json(PRECOMPUTED_DIR / f"{name}.json", f"Analysis '{name}'")


@lru_cache(maxsize=1)
def meta() -> dict:
    return _optional_json(PRECOMPUTED_DIR / "meta.json", "Meta ranges/references")


@lru_cache(maxsize=32)
def experiment(key: str) -> dict:
    return _optional_json(EXPERIMENTS_DIR / f"{key}.json", f"Experiment '{key}'")


@lru_cache(maxsize=32)
def evaluation(key: str) -> dict:
    return _optional_json(EVALUATIONS_DIR / f"{key}.json", f"Evaluation '{key}'")


def model_path(key: str) -> Path:
    path = MODELS_DIR / f"{key}.joblib"
    if not path.is_file():
        raise MissingArtifactError(
            f"Predictor '{key}' is not included in the hosted inference-only demo."
        )
    return path
