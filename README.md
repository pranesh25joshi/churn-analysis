# Churn Lab

An interactive walkthrough of how an ML engineer thinks about churn detection, built from two raw CSV exports.

Every number shown in the app — row counts, churn rates, drift diagnostics, cross-validation scores, holdout metrics, threshold costs and single-customer predictions — is computed live by the FastAPI backend from the two files in `backend/data/`. If a CSV changes, the cached results are invalidated and recomputed.

## What is in the app

Two pages share one design language and one API:

- **Lab** (`/`) — headline findings, EDA, drift checks, and three live tests: a model race, a threshold/cost sweep, and a single-customer predictor with field-by-field contributions.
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

## Reports

- `Churn-Lab-Process-Report.pdf` — full process report.
- `Churn-Lab-Process-Report-Plain.pdf` — the same analysis rewritten as plain-language field notes.

Both reports are generated from captured API responses, so every figure is derived from live data.

## Project layout

```
backend/
  main.py               FastAPI app and request schemas
  requirements.txt
  train.py              original training script (untouched)
  traingpt.py           original GPT training script (untouched)
  engine/
    data.py             loading, cleaning, strategies, ranges, fingerprint
    analysis.py         overview, EDA, drift
    modeling.py         pipelines, CV, evaluation, prediction
    meta.py             narrative scaffolding and column notes
    cache.py            disk cache keyed by config + fingerprint
  data/                 the two source CSVs
  artifacts/            cache and model artifacts (ignored by git)
frontend/
  src/                  React + Vite app (Lab and Article)
  dist/                 built frontend served by FastAPI
```

## Run locally

Backend (Python 3.11+):

```powershell
cd backend
python -m venv venv
.\venv\Scripts\pip install -r requirements.txt
.\venv\Scripts\uvicorn main:app --port 8000
```

Then open <http://127.0.0.1:8000/> for the Lab and <http://127.0.0.1:8000/article> for the Article. The built frontend in `frontend/dist` is served by the same server.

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

## Notes

- `backend/train.py` and `backend/traingpt.py` are kept as delivered and are not used by the app.
- Cached artifacts under `backend/artifacts/` are regenerated automatically.
