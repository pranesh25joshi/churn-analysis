import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  LineChart,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab } from '../state.jsx';
import { FeatureShapeExplorer } from '../components/featureShape.jsx';
import { cx, fixed, int, pct } from '../lib/format.js';
import RaceTest from './lab/RaceTest.jsx';
import CostTest from './lab/CostTest.jsx';
import PredictTest from './lab/PredictTest.jsx';

const RATIOS = ['spend_per_month', 'support_calls_per_month', 'delay_per_usage'];
const CLEAN_BINS_CFG = { strategy: 'clean_cohort', features: RATIOS, binNumeric: true };
const ORIG_BINS_CFG = { strategy: 'original_split', features: RATIOS, binNumeric: true };

function HeroStat({ label, value, sub, tone, loading, children }) {
  return (
    <div className={cx('lab-hero-stat', tone && `is-${tone}`)}>
      <span className="lab-hero-stat-label mono">
        <i className="lab-live-dot" aria-hidden="true" />
        {label}
      </span>
      <span className="lab-hero-stat-value">
        {loading ? <span className="site-shimmer site-shimmer-value" aria-hidden="true" /> : children ?? value}
      </span>
      <span className="lab-hero-stat-sub">{sub}</span>
    </div>
  );
}

function SplitCard({ title, kicker, tone, data, loading, error }) {
  const m = data?.metricsAt05;
  return (
    <div className={cx('lab-split-card', `is-${tone}`)}>
      <div className="lab-split-card-head">
        <span className="lab-split-card-title">{title}</span>
        <span className="lab-split-card-sub mono">
          {kicker}
          {data?.holdout?.rows ? ` · ${int(data.holdout.rows)} rows` : ''}
        </span>
      </div>
      {error ? (
        <p className="lab-split-error">{error}</p>
      ) : loading || !m ? (
        <div className="lab-split-loading" role="status" aria-live="polite">
          <span className="site-shimmer" aria-hidden="true" />
          <span className="site-shimmer" aria-hidden="true" />
          <span className="site-shimmer" aria-hidden="true" />
          <span className="site-shimmer" aria-hidden="true" />
        </div>
      ) : (
        <dl className="lab-split-metrics">
          <div>
            <dt>ROC-AUC</dt>
            <dd className="mono">{fixed(m.roc_auc, 4)}</dd>
          </div>
          <div>
            <dt>F1</dt>
            <dd className="mono">{pct(m.f1, 1)}</dd>
          </div>
          <div>
            <dt>Precision</dt>
            <dd className="mono">{pct(m.precision, 1)}</dd>
          </div>
          <div>
            <dt>Recall</dt>
            <dd className="mono">{pct(m.recall, 1)}</dd>
          </div>
          <div className="lab-split-wide">
            <dt>Flagged at 0.50</dt>
            <dd className="mono">
              {int(m.tp + m.fp)} <small>· {int(m.fp)} wasted offers</small>
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}

export default function LabPage() {
  const { overview, overviewError, loadOverview } = useLab();

  const [eda, setEda] = useState(null);
  const [edaError, setEdaError] = useState(null);
  const [drift, setDrift] = useState(null);
  const [driftError, setDriftError] = useState(null);
  const [evalClean, setEvalClean] = useState(null);
  const [evalOrig, setEvalOrig] = useState(null);
  const [splitError, setSplitError] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setEdaError(null);
    setDriftError(null);
    setSplitError(null);
    api
      .eda()
      .then((v) => alive && setEda(v))
      .catch((e) => alive && setEdaError(e.message));
    api
      .drift()
      .then((v) => alive && setDrift(v))
      .catch((e) => alive && setDriftError(e.message));
    api
      .evaluate(CLEAN_BINS_CFG, 'logreg')
      .then((v) => alive && setEvalClean(v))
      .catch((e) => alive && setSplitError(e.message));
    api
      .evaluate(ORIG_BINS_CFG, 'logreg')
      .then((v) => alive && setEvalOrig(v))
      .catch((e) => alive && setSplitError(e.message));
    return () => {
      alive = false;
    };
  }, [reload]);

  const train = overview?.files?.train;
  const test = overview?.files?.test;
  const overviewLoading = !overview && !overviewError;
  const driftReady = !!drift && !driftError;

  const cleanM = evalClean?.metricsAt05;
  const origM = evalOrig?.metricsAt05;
  const monthly = eda?.categorical?.find((c) => c.feature === 'Contract Length')?.rows?.find((r) => r.value === 'Monthly');
  const adv = drift?.adversarial;
  const merged = drift?.merged;

  return (
    <div className="lab-page">
      {/* ------------------------------------------------------------------ */}
      <section className="lab-hero" aria-labelledby="lab-hero-title">
        <div className="lab-hero-copy">
          <div className="lab-hero-badges">
            <span className="lab-hero-chip">
              <Sparkles size={12} aria-hidden="true" /> Interactive tests on two real churn CSVs
            </span>
            <span className="lab-hero-seed mono">not a textbook · a working notebook</span>
          </div>
          <h1 id="lab-hero-title" className="lab-hero-title">
            Stop guessing features. <em>Run the test.</em>
          </h1>
          <p className="lab-hero-lede">
            I am not writing this as an ML expert. I am someone trying things until the data stops arguing back.
            These are three interactive tests on the two churn files: race six models, price the threshold, and
            score one customer. The API serves stored results generated offline from both CSVs; your choices pick
            which run to load. What I tried first — and what failed — is in the field notes.
          </p>
          <div className="lab-hero-cta">
            <a className="lab-btn primary big" href="#lab-race">
              Jump to the tests <ArrowDown size={15} aria-hidden="true" />
            </a>
            <a className="lab-btn ghost big" href="/article">
              <BookOpen size={15} aria-hidden="true" /> Read the field notes <ArrowRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>

        <aside className="lab-hero-strip glass-node" aria-label="Snapshot of the two CSV files">
          {overviewError && !overview ? (
            <div className="lab-hero-strip-error" role="status">
              <span>Snapshot unavailable: {overviewError}</span>
              <button type="button" className="lab-btn small" onClick={loadOverview}>
                <RotateCcw size={12} aria-hidden="true" /> Retry
              </button>
            </div>
          ) : (
            <div className="lab-hero-stats">
              <HeroStat
                label="Training file"
                loading={overviewLoading}
                sub={
                  train
                    ? `${int(train.churn.churned)} churners · ${int(train.missingTotal)} blank cells`
                    : 'Loading the training snapshot…'
                }
              >
                {train ? (
                  <>
                    {int(train.rows)} <small>rows</small>
                  </>
                ) : null}
              </HeroStat>
              <HeroStat
                label="Test file"
                loading={overviewLoading}
                sub={
                  test
                    ? `${int(test.churn.churned)} churners · ${int(test.churn.stayed)} stayed`
                    : 'Loading the test snapshot…'
                }
              >
                {test ? (
                  <>
                    {int(test.rows)} <small>rows</small>
                  </>
                ) : null}
              </HeroStat>
              <HeroStat
                label="Churn rate · train → test"
                tone="amber"
                loading={overviewLoading}
                sub={train && test ? 'a gap this size is clue #1' : 'Comparing the two files…'}
              >
                {train && test ? (
                  <>
                    {pct(train.churn.rate)} <small>→ {pct(test.churn.rate)}</small>
                  </>
                ) : null}
              </HeroStat>
              <HeroStat
                label="Drift signal · adversarial AUC"
                tone="rose"
                loading={!drift && !driftError}
                sub={
                  driftReady
                    ? `0.500 would mean the files look identical · ${int(adv.n)} rows`
                    : driftError
                      ? 'drift check unavailable'
                      : 'Asking whether a model can tell the two files apart…'
                }
              >
                {driftReady ? fixed(adv.auc, 3) : driftError ? '—' : null}
              </HeroStat>
            </div>
          )}
        </aside>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section className="lab-section lab-findings" aria-labelledby="lab-findings-title">
        <div className="lab-section-head">
          <span className="lab-kicker mono">What the data told me first</span>
          <h2 id="lab-findings-title">Three findings that changed what I tried next.</h2>
          <p>
            No model yet. Just the files, the curves and two honest ways to score the same model. Each finding links
            into the chapter of the field notes where I hit it.
          </p>
        </div>

        <div className="lab-finding-grid">
          {/* Finding 01 — files & drift */}
          <article className="lab-finding lab-finding-files glass-node">
            <div className="lab-finding-head">
              <span className="lab-finding-num mono">01</span>
              <span className="lab-finding-tag mono">Files &amp; drift</span>
            </div>
            <h3 className="lab-finding-title">Two files. Two different rulebooks.</h3>
            <p className="lab-finding-body">
              testing-master is not just a clean holdout of training-master. The two files disagree about how
              churn behaves, and a classifier can tell which file a row came from.
            </p>

            <dl className="lab-fact-list">
              <div>
                <dt>Training rows</dt>
                <dd className="mono">{train ? int(train.rows) : <span className="site-shimmer site-shimmer-line" aria-hidden="true" />}</dd>
              </div>
              <div>
                <dt>Test rows</dt>
                <dd className="mono">{test ? int(test.rows) : <span className="site-shimmer site-shimmer-line" aria-hidden="true" />}</dd>
              </div>
              <div>
                <dt>Adversarial AUC</dt>
                <dd className="mono">
                  {driftReady ? (
                    fixed(adv.auc, 4)
                  ) : driftError ? (
                    '—'
                  ) : (
                    <span className="site-shimmer site-shimmer-line" aria-hidden="true" />
                  )}
                </dd>
              </div>
              <div>
                <dt>Monthly churn · merged</dt>
                <dd className="mono">
                  {driftReady ? (
                    pct(merged.monthly.merged)
                  ) : driftError ? (
                    '—'
                  ) : (
                    <span className="site-shimmer site-shimmer-line" aria-hidden="true" />
                  )}
                </dd>
              </div>
            </dl>
            <p className="lab-fact-note">
              {driftReady
                ? `Adversarial AUC comes from ${adv.folds.length} folds (${adv.folds.map((v) => fixed(v, 3)).join(' / ')}). After merging, the Monthly contract bucket churns at ${pct(merged.monthly.merged)} across ${int(merged.monthly.mergedN)} rows; the merged file is ${pct(merged.trainShare)} training rows.`
                : driftError
                  ? `Drift check failed: ${driftError}`
                  : 'Checking whether a classifier can separate the two files…'}
            </p>

            {monthly ? (
              <div className="lab-mini-callout">
                <span className="lab-mini-callout-title mono">
                  <LineChart size={12} aria-hidden="true" /> Contract = Monthly
                </span>
                <span>
                  {pct(monthly.trainShare)} of train rows, {pct(monthly.testShare)} of test rows. Train churn{' '}
                  <b>{pct(monthly.trainRate)}</b> vs test churn <b>{pct(monthly.testRate)}</b>.
                </span>
              </div>
            ) : edaError ? (
              <p className="lab-inline-error">EDA failed: {edaError}</p>
            ) : (
              <div className="lab-mini-callout is-skeleton" aria-hidden="true">
                <span className="site-shimmer site-shimmer-line" />
                <span className="site-shimmer site-shimmer-line short" />
              </div>
            )}

            <a className="lab-text-link" href="/article#ch-drift">
              How I caught the drift <ArrowRight size={13} aria-hidden="true" />
            </a>
          </article>

          {/* Finding 02 — feature geometry */}
          <article className="lab-finding lab-finding-shape glass-node">
            <div className="lab-finding-head">
              <span className="lab-finding-num mono">02</span>
              <span className="lab-finding-tag mono">Feature geometry</span>
            </div>
            <h3 className="lab-finding-title">Churn jumps at cliffs, not slopes.</h3>
            <p className="lab-finding-body">
              Raw churn is mostly flat, then it falls off a ledge. Toggle a column to see where the training curve
              and the test curve stop agreeing — those ledges are why a straight-line model needed help.
            </p>
            {edaError ? (
              <div className="lab-inline-error">
                Could not load EDA: {edaError}{' '}
                <button type="button" className="lab-btn small" onClick={() => setReload((n) => n + 1)}>
                  Retry
                </button>
              </div>
            ) : (
              <FeatureShapeExplorer eda={eda} chartHeight={238} />
            )}
            <a className="lab-text-link" href="/article#ch-boundary">
              The boundary chapter <ArrowRight size={13} aria-hidden="true" />
            </a>
          </article>

          {/* Finding 03 — clean vs original split */}
          <article className="lab-finding lab-finding-split glass-node">
            <div className="lab-finding-head">
              <span className="lab-finding-num mono">03</span>
              <span className="lab-finding-tag mono">Split illusions</span>
            </div>
            <div className="lab-finding-split-body">
              <div className="lab-finding-split-copy">
                <h3 className="lab-finding-title">The clean split and the original split disagree.</h3>
                <p className="lab-finding-body">
                  {cleanM && origM ? (
                    <>
                      Same LogReg, same ratios, same bins, same 0.50 cut-off. On the clean cohort it flags{' '}
                      <b>{pct((cleanM.tp + cleanM.fp) / evalClean.holdout.rows)}</b> of the holdout at{' '}
                      <b>{pct(cleanM.precision)}</b> precision. Trained on the training file and dropped onto the test
                      file, it flags <b>{pct((origM.tp + origM.fp) / evalOrig.holdout.rows)}</b> of rows at{' '}
                      <b>{pct(origM.precision)}</b> precision. Recall goes up; so does the waste.
                    </>
                  ) : splitError ? (
                    `Could not score the two splits: ${splitError}`
                  ) : (
                    'Scoring LogReg on the clean cohort holdout and on the original split…'
                  )}
                </p>
                <a className="lab-text-link" href="/article#ch-mistakes">
                  The split that lied to me <ArrowRight size={13} aria-hidden="true" />
                </a>
              </div>
              <div className="lab-split-compare">
                <SplitCard
                  title="Clean cohort"
                  kicker="held-out 20% of test file"
                  tone="teal"
                  data={evalClean}
                  loading={!evalClean && !splitError}
                  error={!evalClean ? splitError : null}
                />
                <SplitCard
                  title="Original split"
                  kicker="test file as given"
                  tone="rose"
                  data={evalOrig}
                  loading={!evalOrig && !splitError}
                  error={!evalOrig ? splitError : null}
                />
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section className="lab-tests" aria-labelledby="lab-tests-title">
        <div className="lab-section-head">
          <span className="lab-kicker mono">Now test it yourself</span>
          <h2 id="lab-tests-title">Three tests to try.</h2>
          <p>
            Nothing below is a screenshot. The API serves the numbers you see from a precomputed bundle built
            offline from both CSVs; your inputs choose the configuration, threshold, or customer row — including
            the results that make my earlier choices look silly.
          </p>
          <div className="lab-jump-row" aria-label="Jump to a test">
            <a href="#lab-race" className="lab-jump-chip mono">01 · Model race</a>
            <a href="#lab-cost" className="lab-jump-chip mono">02 · Threshold &amp; cost</a>
            <a href="#lab-predict" className="lab-jump-chip mono">03 · Predictor</a>
          </div>
        </div>

        <div className="lab-tests-stack">
          <RaceTest />
          <CostTest />
          <PredictTest />
        </div>
      </section>
    </div>
  );
}
