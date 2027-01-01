"""Churn Lab API — FastAPI backend.

The hosted server is inference-only: every number the frontend displays is
read from JSON/model artifacts precomputed offline by ``precompute.py`` under
``backend/artifacts/precomputed``.

Run from the ``backend`` directory:
    uvicorn main:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

_DATA_DIR = Path(__file__).resolve().parent / "data"
_TRAIN_FILE = "customer_churn_dataset-training-master.csv"
_TEST_FILE = "customer_churn_dataset-testing-master.csv"


def _light_fingerprint() -> str:
    """Stat the CSV files without importing pandas/sklearn or reading them."""
    parts = []
    for name in (_TRAIN_FILE, _TEST_FILE):
        try:
            st = (_DATA_DIR / name).stat()
            parts.append(f"{name}:{st.st_size}:{st.st_mtime_ns}")
        except OSError:
            parts.append(f"{name}:missing")
    return "|".join(parts)


app = FastAPI(
    title="Churn Lab API",
    description="An interactive walkthrough of how an ML engineer thinks about churn detection.",
    version="1.0.0",
)

_DEFAULT_CORS = (
    "http://localhost:5173,http://127.0.0.1:5173,"
    "http://localhost:4173,http://127.0.0.1:4173"
)
_cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", _DEFAULT_CORS).split(",")
    if origin.strip()
]
_cors_origin_regex = os.getenv("CORS_ORIGIN_REGEX") or None

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=_cors_origin_regex,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # Surface a readable message to the lab UI instead of an opaque 500 page.
    return JSONResponse(status_code=500, content={"detail": f"{type(exc).__name__}: {exc}"})


# ---------------------------------------------------------------------------
# Request schemas
# ---------------------------------------------------------------------------
class ExperimentConfig(BaseModel):
    strategy: Literal["clean_cohort", "original_split", "merged"] = "clean_cohort"
    model: str = "hist_gb"
    features: list[str] = Field(default_factory=list)
    bin_numeric: bool = False
    force: bool = False


class PredictRequest(BaseModel):
    strategy: Literal["clean_cohort", "original_split", "merged"] = "clean_cohort"
    model: str = "hist_gb"
    features: list[str] = Field(default_factory=list)
    bin_numeric: bool = False
    threshold: float = Field(default=0.5, ge=0.01, le=0.99)

    age: float = Field(ge=18, le=65)
    gender: Literal["Male", "Female"]
    tenure: float = Field(ge=1, le=60)
    usage_frequency: float = Field(ge=1, le=30)
    support_calls: float = Field(ge=0, le=10)
    payment_delay: float = Field(ge=0, le=30)
    subscription_type: Literal["Basic", "Standard", "Premium"]
    contract_length: Literal["Monthly", "Quarterly", "Annual"]
    total_spend: float = Field(ge=100, le=1000)
    last_interaction: float = Field(ge=1, le=30)


# ---------------------------------------------------------------------------
# Meta & data inspection
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "data": {"train": _TRAIN_FILE, "test": _TEST_FILE},
        "fingerprint": _light_fingerprint(),
    }


@app.get("/api/meta")
def get_meta():
    from engine import data, meta, precomputed

    ranges = precomputed.meta()["ranges"]
    return {
        "app": {
            "name": "Churn Lab",
            "tagline": "Think like an ML engineer before you fit a model.",
        },
        "columns": meta.COLUMNS,
        "rawNumeric": data.RAW_NUMERIC,
        "rawCategorical": data.RAW_CATEGORICAL,
        "rawFeatures": data.RAW_FEATURES,
        "target": data.TARGET,
        "idColumn": data.ID_COLUMN,
        "arenaModels": meta.ARENA_MODELS,
        "shortlist": meta.SHORTLIST,
        "constraints": meta.CONSTRAINTS,
        "engineered": meta.ENGINEERED_CANDIDATES,
        "strategies": list(meta.STRATEGY_META.values()),
        "ranges": ranges,
        "categories": {
            "Gender": ["Female", "Male"],
            "Subscription Type": ["Basic", "Standard", "Premium"],
            "Contract Length": ["Monthly", "Quarterly", "Annual"],
        },
        "defaults": {
            "strategy": "clean_cohort",
            "features": ["spend_per_month", "support_calls_per_month", "delay_per_usage"],
            "bin_numeric": False,
            "arenaModel": "hist_gb",
        },
    }


@app.get("/api/overview")
def get_overview():
    from engine import precomputed

    return precomputed.analysis("overview")


@app.get("/api/eda")
def get_eda():
    from engine import precomputed

    return precomputed.analysis("eda")


@app.get("/api/drift")
def get_drift():
    from engine import precomputed

    return precomputed.analysis("drift")


# ---------------------------------------------------------------------------
# Experiments & evaluation (read-only precomputed artifacts; no live training)
# ---------------------------------------------------------------------------
@app.post("/api/experiments/run")
def run_experiment(cfg: ExperimentConfig):
    from engine.config import config_key, normalize_config
    from engine.precomputed import MissingArtifactError, experiment

    try:
        key = config_key(normalize_config(cfg.model_dump()))
        return experiment(key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MissingArtifactError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/evaluate")
def evaluate(cfg: ExperimentConfig):
    from engine.config import config_key, normalize_config
    from engine.precomputed import MissingArtifactError, evaluation

    try:
        key = config_key(normalize_config(cfg.model_dump()))
        return evaluation(key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MissingArtifactError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/predict")
def predict(req: PredictRequest):
    from engine.inference import predict_customer
    from engine.precomputed import MissingArtifactError

    customer = {
        "Age": req.age,
        "Gender": req.gender,
        "Tenure": req.tenure,
        "Usage Frequency": req.usage_frequency,
        "Support Calls": req.support_calls,
        "Payment Delay": req.payment_delay,
        "Subscription Type": req.subscription_type,
        "Contract Length": req.contract_length,
        "Total Spend": req.total_spend,
        "Last Interaction": req.last_interaction,
    }
    payload = {
        "strategy": req.strategy,
        "model": req.model,
        "features": req.features,
        "bin_numeric": req.bin_numeric,
        "threshold": req.threshold,
        **customer,
    }
    try:
        return predict_customer(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MissingArtifactError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Serve the built frontend (when `frontend/dist` exists) from the same server.
# Set SERVE_FRONTEND=0 to run this server as an API-only backend (the UI is
# then hosted separately, e.g. on Vercel).
# ---------------------------------------------------------------------------
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
# API-only by default; set SERVE_FRONTEND=1 only for a local single-service run.
_SERVE_FRONTEND = os.getenv("SERVE_FRONTEND", "0").strip().lower() in {
    "1",
    "true",
    "yes",
    "on",
}

if _SERVE_FRONTEND and FRONTEND_DIST.exists():
    _INDEX = FRONTEND_DIST / "index.html"

    @app.get("/article", include_in_schema=False)
    @app.get("/article/", include_in_schema=False)
    def article_page():
        # The frontend uses History API routing: /article resolves to the same
        # SPA shell, and React picks the page from window.location.pathname.
        return FileResponse(_INDEX)

    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
else:

    @app.get("/")
    def root():
        return {
            "message": "Churn Lab API is running. Frontend dev server expected at http://localhost:5173",
            "docs": "/docs",
        }
