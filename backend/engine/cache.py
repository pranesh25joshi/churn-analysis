"""Tiny disk-cache helpers.

Analysis and experiment results are deterministic for a given data snapshot, so
we cache them as JSON under ``backend/artifacts/cache``.  Every cache entry is
tagged with a data fingerprint (file size + mtime of both CSVs); if the data
changes, the entry is ignored and recomputed.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = BACKEND_DIR / "artifacts"
CACHE_DIR = ARTIFACTS_DIR / "cache"
MODELS_DIR = ARTIFACTS_DIR / "models"

for _d in (CACHE_DIR, MODELS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def read_cache(name: str, fingerprint: str) -> Any | None:
    path = CACHE_DIR / f"{name}.json"
    try:
        with path.open("r", encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, ValueError):
        return None
    if doc.get("fingerprint") != fingerprint:
        return None
    return doc.get("payload")


def write_cache(name: str, fingerprint: str, payload: Any) -> None:
    path = CACHE_DIR / f"{name}.json"
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        json.dump({"fingerprint": fingerprint, "payload": payload}, fh)
    os.replace(tmp, path)
