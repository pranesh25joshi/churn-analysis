"""Static reference content for the lab: column meanings, model families,
constraints, feature-engineering candidates, strategies and EDA bins.

All *numbers* shown in the app are computed live from the CSVs in
``analysis.py`` / ``modeling.py`` — this module only holds the narrative
scaffolding and the rules used by the frontend to reason about the shortlist.
"""
from __future__ import annotations

# ---------------------------------------------------------------------------
# Columns
# ---------------------------------------------------------------------------
COLUMNS = [
    {
        "name": "CustomerID",
        "role": "id",
        "about": "Unique customer identifier.",
        "action": "Drop",
        "action_tone": "drop",
        "why": "An ID can be memorised but never generalises. No predictive signal, only noise.",
    },
    {
        "name": "Age",
        "role": "numeric",
        "about": "Customer age in years (18–65).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Continuous signal. Check whether its effect is a slope or a cliff before choosing a model.",
    },
    {
        "name": "Gender",
        "role": "categorical",
        "about": "Male / Female.",
        "action": "Keep · categorical",
        "action_tone": "keep",
        "why": "Binary category — encode it (one-hot) rather than pretending Male=1, Female=2.",
    },
    {
        "name": "Tenure",
        "role": "numeric",
        "about": "Months the customer has been subscribed (1–60).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Loyalty signal, and a denominator for rate features (spend per month, calls per month).",
    },
    {
        "name": "Usage Frequency",
        "role": "numeric",
        "about": "Times the service was used in a billing period (1–30).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Engagement. Low usage can be an early warning — but the direction can flip by cohort.",
    },
    {
        "name": "Support Calls",
        "role": "numeric",
        "about": "Support calls made (0–10).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Friction signal. Watch for a threshold rather than a straight-line relationship.",
    },
    {
        "name": "Payment Delay",
        "role": "numeric",
        "about": "Days past due on payment (0–30).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Billing-risk signal. Often a cliff: fine until late, then suddenly risky.",
    },
    {
        "name": "Subscription Type",
        "role": "categorical",
        "about": "Basic / Standard / Premium.",
        "action": "Keep · categorical",
        "action_tone": "keep",
        "why": "Service tier. Three unordered categories → one-hot encode.",
    },
    {
        "name": "Contract Length",
        "role": "categorical",
        "about": "Monthly / Quarterly / Annual.",
        "action": "Keep · categorical",
        "action_tone": "keep",
        "why": "Commitment duration. Outcome of the contract can leak the target in some datasets — check drift.",
    },
    {
        "name": "Total Spend",
        "role": "numeric",
        "about": "Total amount spent by the customer (100–1000).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Monetary value. Alone it ignores how long the customer has been around — a candidate for a ratio.",
    },
    {
        "name": "Last Interaction",
        "role": "numeric",
        "about": "Days since the last interaction with the company (1–30).",
        "action": "Keep · numeric",
        "action_tone": "keep",
        "why": "Recency signal. Useful only if it actually moves churn in the cohort you train on.",
    },
    {
        "name": "Churn",
        "role": "target",
        "about": "1 = customer left, 0 = customer stayed.",
        "action": "Target",
        "action_tone": "target",
        "why": "The label you predict. Never include it as a feature.",
    },
]

# ---------------------------------------------------------------------------
# Candidate models that appear in the Model Arena (ones we actually fit)
# ---------------------------------------------------------------------------
ARENA_MODELS = [
    {
        "id": "logreg",
        "name": "Logistic Regression",
        "short": "LogReg",
        "family": "Linear model",
        "role": "Baseline",
        "tone": "blue",
        "geometry": "Draws one straight boundary (a hyperplane): churn log-odds are a weighted sum of the features.",
        "about": (
            "The performance floor every other model has to beat. Fast, tiny and "
            "transparent: each feature gets one coefficient, one direction, one slope."
        ),
        "keep_reason": "Always keep as the baseline — it tells you how much non-linear signal is worth.",
        "expect": "Under-fits thresholds: a straight line cannot trace a flat-then-cliff shape unless you add bins.",
    },
    {
        "id": "gaussian_nb",
        "name": "Gaussian Naive Bayes",
        "short": "GaussianNB",
        "family": "Probabilistic (generative)",
        "role": "Eliminated by EDA",
        "tone": "rose",
        "geometry": "Assumes every feature is an independent bell curve and multiplies their probabilities.",
        "about": (
            "Counts how likely each feature value is for churners vs stayers under a "
            "Gaussian assumption, then multiplies — so two violations stack up: "
            "non-Gaussian features and features that depend on each other."
        ),
        "keep_reason": "Included so you can see for yourself: it runs in a second and trails the field.",
        "expect": "Trails the field because its distribution assumptions are wrong for this data.",
    },
    {
        "id": "decision_tree",
        "name": "Decision Tree",
        "short": "DecisionTree",
        "family": "Tree",
        "role": "Debug tool",
        "tone": "violet",
        "geometry": "Nested if/else questions: 'Support Calls ≥ 5? Payment Delay > 15?' — axis-aligned boxes.",
        "about": (
            "A single tree is the most human-readable non-linear model. With a depth "
            "cap it is a great debugging tool to see the top rules; without one it "
            "memorises noise and outputs coarse, jagged probabilities."
        ),
        "keep_reason": "Use it to read the top rules, then move to an ensemble that averages many trees.",
        "expect": "Captures the cliffs well; slightly behind the ensembles and more variance-prone.",
    },
    {
        "id": "random_forest",
        "name": "Random Forest",
        "short": "RandomForest",
        "family": "Tree ensemble · bagging",
        "role": "Contender",
        "tone": "amber",
        "geometry": "Hundreds of deep, decorrelated trees, each trained on a random subset, votes averaged.",
        "about": (
            "Bagging fixes a single tree's variance by averaging many trees. It nails "
            "thresholds and interactions — but every tree is stored in the artifact, "
            "so check size and inference cost before shipping."
        ),
        "keep_reason": "Strong contender: test it against boosting, then compare artifact size and latency.",
        "expect": "Near the top on AUC; usually the heaviest model on disk.",
    },
    {
        "id": "hist_gb",
        "name": "HistGradientBoosting",
        "short": "HistGB",
        "family": "Tree ensemble · boosting",
        "role": "Primary candidate",
        "tone": "teal",
        "geometry": "Shallow trees added one at a time, each new tree fixing the errors of the ensemble so far.",
        "about": (
            "Scikit-learn's histogram-based gradient boosting: bins feature values to "
            "train deep ensembles of shallow trees in seconds, with built-in early "
            "stopping. The default industry choice for tabular problems like churn."
        ),
        "keep_reason": "Primary candidate — built for tabular thresholds, fast, small artifact, native probabilities.",
        "expect": "Top AUC, tiny artifact, fast single-row inference.",
    },
    {
        "id": "xgboost",
        "name": "XGBoost",
        "short": "XGBoost",
        "family": "Tree ensemble · boosting",
        "role": "Primary candidate",
        "tone": "teal",
        "geometry": "Regularised gradient boosting: like HistGB but with a different tree-growth and penalty recipe.",
        "about": (
            "The long-time Kaggle and industry workhorse. Histogram-based training "
            "makes it fast at this scale; L1/L2 penalties on leaf weights keep it "
            "regularised."
        ),
        "keep_reason": "Primary candidate — compare head-to-head with HistGB on AUC, fit time and size.",
        "expect": "Effectively tied with HistGB; fastest fit time, similar artifact size.",
    },
]

# ---------------------------------------------------------------------------
# Model shortlist board (stage 03).  Models can be vetoed by the engineering
# constraints the user toggles on that page.
# ---------------------------------------------------------------------------
CONSTRAINTS = [
    {
        "id": "latency",
        "label": "Single-row API scoring must be fast",
        "detail": "A churn score is needed on demand inside the FastAPI endpoint — milliseconds, not a full scan of the training set.",
    },
    {
        "id": "scale",
        "label": "Training set is large (60k – 500k rows)",
        "detail": "Anything that scales quadratically or cubically with the number of rows will not finish in reasonable time.",
    },
    {
        "id": "probabilities",
        "label": "We need ranked probabilities",
        "detail": "Retention teams act on risk order, so scores must be comparable across customers (not just 0/1 votes).",
    },
]

SHORTLIST = [
    {
        "id": "logreg",
        "name": "Logistic Regression",
        "family": "Linear",
        "geometry": "One straight hyperplane: w₁x₁ + w₂x₂ + …",
        "base_verdict": "Baseline only",
        "tone": "blue",
        "vetoes": [],
        "evidence": [
            "A straight line cannot bend around the flat-then-cliff jumps in Support Calls and Payment Delay unless you plant bins first.",
            "It never over-fits here — train and CV scores match — so its ceiling is bias (under-fitting), not variance.",
        ],
    },
    {
        "id": "gaussian_nb",
        "name": "Gaussian Naive Bayes",
        "family": "Probabilistic",
        "geometry": "Independent Gaussian bells multiplied together.",
        "base_verdict": "Drop",
        "tone": "rose",
        "vetoes": [],
        "evidence": [
            "The numeric features are closer to flat/uniform boxes than bell curves — wrong distribution assumption.",
            "Churn depends on combinations (high support calls AND late payment AND …), but Naive Bayes assumes features never interact.",
            "Its probabilities are poorly calibrated, which breaks cost-based thresholding.",
        ],
    },
    {
        "id": "knn",
        "name": "K-Nearest Neighbours",
        "family": "Instance-based",
        "geometry": "Votes from the k closest rows in feature space.",
        "base_verdict": "Conditional — batch only",
        "tone": "amber",
        "vetoes": [
            {"constraint": "latency", "text": "It stores the entire training set and computes distances to every row on every request — far too slow inside the API."},
            {"constraint": "scale", "text": "At 60k+ rows every prediction scans tens of thousands of neighbours; memory and latency blow up."},
        ],
        "evidence": [
            "Needs to keep all training rows in memory, so the 'model' is the dataset.",
            "One-hot columns distort Euclidean distance and churn depends on thresholds, not neighbourhoods.",
        ],
    },
    {
        "id": "svc",
        "name": "Kernel SVM (SVC)",
        "family": "Margin-based",
        "geometry": "A curved boundary found via pairwise similarities.",
        "base_verdict": "Conditional — tiny samples only",
        "tone": "amber",
        "vetoes": [
            {"constraint": "scale", "text": "Kernel SVM scales between O(N²) and O(N³) with rows — on 60k–500k rows training simply stalls."},
            {"constraint": "latency", "text": "predict() must compare against many support vectors per request, hurting single-row latency."},
        ],
        "evidence": [
            "Scales quadratically–cubically with the number of rows; it hangs at this dataset size.",
            "Turning on probability=True makes it even slower (internal cross-validation).",
        ],
    },
    {
        "id": "decision_tree",
        "name": "Single Decision Tree",
        "family": "Tree",
        "geometry": "Axis-aligned if/else splits: 'Support Calls ≥ 5?'",
        "base_verdict": "Debug, then drop",
        "tone": "violet",
        "vetoes": [],
        "evidence": [
            "Splits match the step-shaped cliffs naturally — great for reading the top rules.",
            "Left unconstrained it memorises noise; even regularised, one tree gives coarse probabilities and high variance.",
        ],
    },
    {
        "id": "random_forest",
        "name": "Random Forest",
        "family": "Tree ensemble (bagging)",
        "geometry": "Many deep trees, averaged votes.",
        "base_verdict": "Contender",
        "tone": "amber",
        "vetoes": [],
        "evidence": [
            "Captures cliffs and interactions while fixing a single tree's variance.",
            "Hundreds of deep trees can bloat the artifact and slow cold starts — verify size and latency in the Arena.",
        ],
    },
    {
        "id": "boosting",
        "name": "Gradient Boosting (HistGB / XGBoost)",
        "family": "Tree ensemble (boosting)",
        "geometry": "Shallow trees added sequentially, each fixing earlier errors.",
        "base_verdict": "Primary candidate",
        "tone": "teal",
        "vetoes": [],
        "evidence": [
            "Isolates sharp thresholds with a handful of splits and models feature interactions automatically.",
            "Histogram binning trains in seconds on 60k–500k rows, with early stopping, small artifacts and fast single-row inference.",
            "Industry standard for tabular churn APIs.",
        ],
    },
]

# ---------------------------------------------------------------------------
# Feature engineering candidates (stage 04)
# ---------------------------------------------------------------------------
ENGINEERED_CANDIDATES = [
    {
        "id": "spend_per_month",
        "name": "spend_per_month",
        "label": "Monthly spend intensity",
        "formula": "Total Spend ÷ Tenure",
        "hypothesis": "How much a customer pays per month of the relationship. Normalises a big total by how long they have actually been around.",
        "kind": "ratio",
    },
    {
        "id": "support_calls_per_month",
        "name": "support_calls_per_month",
        "label": "Friction rate",
        "formula": "Support Calls ÷ Tenure",
        "hypothesis": "Frustration per month of loyalty. A 10-year customer calling support 6 times is different from a 2-month customer doing the same.",
        "kind": "ratio",
    },
    {
        "id": "delay_per_usage",
        "name": "delay_per_usage",
        "label": "Delay per use",
        "formula": "Payment Delay ÷ Usage Frequency",
        "hypothesis": "How late someone pays relative to how much they actually use the product.",
        "kind": "ratio",
    },
    {
        "id": "bin_numeric",
        "name": "threshold bins",
        "label": "Threshold bins (a geometry fix)",
        "formula": "KBinsDiscretizer(10 quantile bins, one-hot) on 6 numeric columns",
        "hypothesis": "Not a ratio at all: turns each numeric column into step-shaped buckets so a linear model can bend around cliffs. Trees split natively, so they gain nothing from it.",
        "kind": "geometry",
    },
]

# ---------------------------------------------------------------------------
# Dataset strategies (stage 02)
# ---------------------------------------------------------------------------
STRATEGY_META = {
    "clean_cohort": {
        "id": "clean_cohort",
        "label": "Clean cohort",
        "title": "Train on testing-master.csv only",
        "tagline": "Recommended for the app",
        "recommended": True,
        "summary": "Use the 64,374-row file as one consistent cohort; hold out a stratified 20% and cross-validate on the rest.",
        "pro": "One rulebook, plenty of rows, learnable structure with no contradictory labels.",
        "con": "Uses 64k rows instead of 505k — still more than enough for a tabular churn model.",
    },
    "original_split": {
        "id": "original_split",
        "label": "Original split",
        "title": "Keep the files as given",
        "tagline": "The honest benchmark",
        "recommended": False,
        "summary": "Fit on training-master.csv and evaluate on testing-master.csv untouched — the way unseen tomorrow's data actually arrives.",
        "pro": "Mirrors real production drift: you see the crash before shipping.",
        "con": "The rules differ between files, so the model learns hard thresholds that do not hold on the test file.",
    },
    "merged": {
        "id": "merged",
        "label": "Merged",
        "title": "Merge both files and re-split",
        "tagline": "The tempting trap",
        "recommended": False,
        "summary": "Concatenate both files (505,206 rows) and do a fresh stratified 80/20 split.",
        "pro": "Largest dataset and comfortable offline scores.",
        "con": "87% of rows come from the rule-heavy file, and identical customers can carry opposite labels — scores are inflated.",
    },
}

# ---------------------------------------------------------------------------
# EDA bin edges (shared between train and test so the curves are comparable)
# ---------------------------------------------------------------------------
BIN_EDGES = {
    "Age": [17, 25, 30, 35, 40, 45, 50, 55, 65],
    "Tenure": [0, 12, 24, 36, 48, 60],
    "Usage Frequency": [0, 5, 10, 15, 20, 25, 30],
    "Support Calls": [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    "Payment Delay": [-1, 5, 10, 15, 20, 25, 30],
    "Total Spend": [99, 200, 300, 400, 500, 600, 700, 800, 900, 1000],
    "Last Interaction": [0, 5, 10, 15, 20, 25, 30],
}

# Rules compared between the two files on the Trust Check page.
DRIFT_RULES = [
    ("Contract is Monthly", "Contract Length == 'Monthly'"),
    ("Age over 50", "Age > 50"),
    ("Total Spend under 500", "Total Spend < 500"),
    ("Payment Delay over 20 days", "Payment Delay > 20"),
    ("5 or more Support Calls", "Support Calls >= 5"),
]
