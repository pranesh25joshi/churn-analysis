# Churn Lab

An interactive walkthrough of how an ML engineer thinks about churn detection, built from two raw CSV exports.

Every number shown in the app - row counts, churn rates, drift diagnostics, cross-validation scores, holdout metrics, threshold costs and single-customer predictions - is served by the FastAPI backend. In production the API is inference-only and reads tracked JSON/joblib artifacts from `backend/artifacts/precomputed/`, generated offline from the two files in `backend/data/`. Regenerate that bundle with `backend/precompute.py` after changing the data or model settings.

## What is in the app

Two pages share one design language and one API:

- **Lab** (`/`) - headline findings, EDA, drift checks, and three interactive tests: a model race, a threshold/cost sweep, and a single-customer predictor with field-by-field contributions.
- **Article** (`/article`) — first-person field notes telling the same story as a narrative.

The backend exposes:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Liveness and CSV fingerprint |
| `GET /api/meta` | Column metadata, model shortlist, constraints, feature ranges, defaults |
| `GET /api/overview` | File facts and churn splits |
| `GET /api/eda` | Binned numeric curves, categorical tables, simple rules, correlations |
| `GET /api/drift` | Adversarial validation, merged-pool statistics |
| `POST /api/experiments/run` | 5-fold CV experiment (cached on disk) |
| `POST /api/evaluate` | Holdout metrics, threshold sweep, curves, calibration, importance |
| `POST /api/predict` | Single-customer score, flag, baseline and contributions |

## Project layout

```
backend/
  main.py               FastAPI app and request schemas
  requirements.txt      serving dependencies
  requirements-train.txt  offline precompute extras
  train.py              original training script (untouched)
  traingpt.py           original GPT training script (untouched)
  engine/
    config.py           config validation and deterministic artifact keys
    data.py             loading, cleaning, strategies, ranges, fingerprint
    analysis.py         overview, EDA, drift
    modeling.py         pipelines, CV, evaluation, offline prediction
    inference.py        lightweight serving inference + FeatureEngineer
    precomputed.py      read-only artifact loader (missing -> 404)
    meta.py             narrative scaffolding and column notes
    cache.py            disk cache keyed by config + fingerprint
  data/                 the two source CSVs
  artifacts/            local cache/models (ignored) + tracked precomputed/ bundle
  precompute.py         offline generator for artifacts/precomputed/
frontend/
  src/                  React + Vite app (Lab and Article)
  dist/                 built frontend (served only when SERVE_FRONTEND=1)
```

## Run locally

Backend (Python 3.11+):

```powershell
cd backend
python -m venv venv
.\venv\Scripts\pip install -r requirements.txt
.\venv\Scripts\uvicorn main:app --port 8000
```

The API is available at <http://127.0.0.1:8000/api/health>. The server is
API-only by default; to have FastAPI serve the built frontend from
`frontend/dist` as a single service, set `SERVE_FRONTEND=1` before starting it
(and open <http://127.0.0.1:8000/>).

The hosted demo is inference-only: the API reads tracked JSON payloads and
compressed model files from `backend/artifacts/precomputed/`, generated offline
by `backend/precompute.py`. It never reads the CSVs or trains models at request
time. To regenerate those artifacts after changing data or model settings:

```powershell
cd backend
.\venv\Scripts\pip install -r requirements-train.txt
.\venv\Scripts\python precompute.py
```

To work on the frontend with hot reload:

```powershell
cd frontend
npm install
npm run dev
```

The dev server runs on port 5173 and calls the backend at port 8000.

## Data

- `backend/data/customer_churn_dataset-training-master.csv` — 440,833 rows, 12 columns (1 blank row).
- `backend/data/customer_churn_dataset-testing-master.csv` — 64,374 rows, 12 columns.

The two files are not drawn from the same population. The project uses the testing file as a clean cohort (80/20 stratified train/holdout), keeps the original train-on-first/score-on-second split as a stress benchmark, and rejects pooling the files. See the reports for the full reasoning.

## Deploy on Render

The repo includes a `render.yaml` blueprint:

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, connect the repository and apply.
3. Render builds with `pip install -r requirements.txt` in `backend/` and starts `uvicorn main:app --host 0.0.0.0 --port $PORT` (one worker, no reload).
4. The server is **API-only by default** and `render.yaml` also sets `SERVE_FRONTEND=0`; `/api/health` is the health check and `/` returns API info. Host the UI on Vercel (below).
5. `render.yaml` also sets single-thread/memory-friendly defaults: `WEB_CONCURRENCY=1`, `MALLOC_ARENA_MAX=2`, `OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1`, `MKL_NUM_THREADS=1`, `NUMEXPR_NUM_THREADS=1`.

The free instance has 512 MB RAM. Serving only reads precomputed artifacts, so no CSV parsing, EDA, or model training happens in production. Some experiment configurations not included in `backend/artifacts/precomputed/` return a clear error instead of training on the 512 MB instance; run `precompute.py` locally to add them. The filesystem is ephemeral, so the local `artifacts/cache` and `artifacts/models` directories are rebuildable after restart; `artifacts/precomputed` is committed.

## Frontend on Vercel

The UI is deployed separately from the Render API:

1. Deploy the backend on Render as above, and note its URL (e.g. `https://churn-lab.onrender.com`).
2. In Vercel: **Add New → Project**, import this repository, and set **Root Directory** to `frontend` (Framework Preset: Vite; Build Command: `npm run build`; Output Directory: `dist`).
3. Add an environment variable for Production (and Preview if wanted):
   `VITE_API_BASE_URL = https://churn-lab.onrender.com` (no trailing slash, no `/api`).
4. Deploy. `frontend/vercel.json` rewrites `/article` and other client routes to `index.html`.
5. The backend allows cross-origin requests; `render.yaml` sets `CORS_ORIGINS=*`, or set `CORS_ORIGINS=https://your-app.vercel.app` in Render if you want to restrict it.

When `VITE_API_BASE_URL` is unset, the frontend calls same-origin `/api` (local dev proxy, or a single service started with `SERVE_FRONTEND=1`). Vite embeds the variable at build time, so redeploy on Vercel after changing it.

## Notes

- `backend/train.py` and `backend/traingpt.py` are kept as delivered and are not used by the app.
- Local `backend/artifacts/cache/` and `backend/artifacts/models/` are rebuildable and gitignored; `backend/artifacts/precomputed/` is generated by `precompute.py` and committed.
