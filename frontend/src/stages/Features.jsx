import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlaskConical,
  Play,
  ArrowRight,
  Braces,
  ShieldCheck,
  Layers,
  CheckCircle2,
  CircleDashed,
  Sparkles,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab } from '../state.jsx';
import {
  StageHeader,
  Card,
  Callout,
  Checkpoint,
  PageNav,
  Reveal,
  Badge,
  SectionTitle,
  Segmented,
  Spinner,
  ErrorNote,
} from '../components/ui.jsx';
import { Switch, Term, Disclosure, CopyButton, HoverPreview, toast, Spotlight } from '../components/interactive.jsx';
import { pct, fixed, signed, cx, settingsSig, int } from '../lib/format.js';

const PIPELINE_CODE = `class FeatureEngineer(BaseEstimator, TransformerMixin):
    def __init__(self, ratios=()):
        self.ratios = tuple(ratios)

    def fit(self, X, y=None):
        return self                       # nothing is learned -> nothing can leak

    def transform(self, X):
        X = X.copy()
        if "spend_per_month" in self.ratios:
            X["spend_per_month"] = X["Total Spend"] / X["Tenure"]
        if "support_calls_per_month" in self.ratios:
            X["support_calls_per_month"] = X["Support Calls"] / X["Tenure"]
        if "delay_per_usage" in self.ratios:
            X["delay_per_usage"] = X["Payment Delay"] / X["Usage Frequency"]
        return X

def build_pipeline(model, ratios, bin_numeric):
    numeric = NUMERIC + list(ratios)
    steps = [("num", StandardScaler(), numeric)]
    if bin_numeric:
        steps.append(("bins", KBinsDiscretizer(n_bins=10, encode="onehot",
                                               strategy="quantile"), BIN_COLUMNS))
    steps.append(("cat", OneHotEncoder(handle_unknown="ignore", drop="first"),
                  CATEGORICAL))
    return Pipeline([
        ("fe",  FeatureEngineer(ratios)),   # 1. domain ratios
        ("pre", ColumnTransformer(steps)),  # 2. scale | one-hot | bins
        ("clf", make_estimator(model)),     # 3. classifier
    ])`;

function verdictFor(row, base) {
  if (!row || !base || row.kind === 'raw' || row.sig === base.sig) {
    return { label: 'Baseline', tone: 'slate' };
  }
  const delta = row.run.metrics.roc_auc.mean - base.run.metrics.roc_auc.mean;
  if (delta >= 0.01) return { label: 'Keep — clear lift', tone: 'teal', delta };
  if (delta > 0.002) return { label: 'Marginal — cheap?', tone: 'amber', delta };
  if (delta < -0.002) return { label: 'Drop — hurts', tone: 'rose', delta };
  return { label: 'Noise — not evidence', tone: 'slate', delta };
}

export default function Features() {
  const { meta, settings, state, probeModel, setProbeModel, toggleFeature, setBinNumeric, sig } = useLab();
  const [labRuns, setLabRuns] = useState({});
  const labRunsRef = useRef({});
  const strategy = settings.strategy;

  const probeLabel = probeModel === 'logreg' ? 'Logistic Regression' : 'HistGradientBoosting';
  const ratios = useMemo(() => meta.engineered.filter((e) => e.kind === 'ratio'), [meta.engineered]);
  const ratioIds = useMemo(() => ratios.map((r) => r.id), [ratios]);
  const binCandidate = meta.engineered.find((e) => e.kind === 'geometry');

  const keyFor = useCallback(
    (cfg, probe) =>
      `${strategy}|${[...cfg.features].sort().join('+') || 'raw'}|${cfg.binNumeric ? 'bins' : 'nobins'}|${probe}`,
    [strategy],
  );

  const ensure = useCallback(
    async (cfg, probe, opts = {}) => {
      const key = keyFor(cfg, probe);
      const current = labRunsRef.current[key];
      if (current?.status === 'done' || current?.status === 'running') return;
      const set = (entry) => {
        labRunsRef.current = { ...labRunsRef.current, [key]: entry };
        setLabRuns((prev) => ({ ...prev, [key]: entry }));
      };
      set({ status: 'running' });
      try {
        const run = await api.runExperiment(
          { strategy, features: cfg.features, binNumeric: cfg.binNumeric },
          probe,
        );
        set({ status: 'done', run });
        if (opts.toast) {
          toast(`${run.model.short} · validation ROC-AUC ${fixed(run.metrics.roc_auc.mean, 4)}`, 'teal');
        }
      } catch (err) {
        set({ status: 'error', error: err.message });
      }
    },
    [keyFor, strategy],
  );

  // Rows shown in the experiment log.
  const rows = useMemo(() => {
    const list = [];
    const bySig = new Map();
    const add = (label, cfg, kind) => {
      const rowSig = settingsSig({ strategy, features: cfg.features, binNumeric: cfg.binNumeric });
      if (bySig.has(rowSig)) {
        const existing = bySig.get(rowSig);
        if (kind === 'current') {
          existing.label =
            existing.kind === 'raw' ? 'Raw features only — your current selection' : `${existing.label} — your current selection`;
          existing.isCurrent = true;
        }
        return;
      }
      const row = { sig: rowSig, label, cfg, kind, isCurrent: kind === 'current', key: keyFor(cfg, probeModel) };
      bySig.set(rowSig, row);
      list.push(row);
    };
    add('Raw features only (baseline)', { features: [], binNumeric: false }, 'raw');
    ratioIds.forEach((r) => add(`Raw + ${r}`, { features: [r], binNumeric: false }, 'single'));
    add('Raw + threshold bins (geometry fix)', { features: [], binNumeric: true }, 'bins');
    add('Your current selection', { features: settings.features, binNumeric: settings.binNumeric }, 'current');
    return list;
  }, [strategy, ratioIds, settings.features, settings.binNumeric, probeModel, keyFor]);

  // When probe or strategy changes: run the baseline (and, for the fast linear
  // probe, the single-feature screens and the bins test automatically).
  useEffect(() => {
    let cancelled = false;
    const probe = probeModel;
    const go = async () => {
      await ensure({ features: [], binNumeric: false }, probe);
      if (cancelled || probe !== 'logreg') return;
      for (const r of ratioIds) {
        if (cancelled) return;
        await ensure({ features: [r], binNumeric: false }, probe);
      }
      if (cancelled) return;
      await ensure({ features: [], binNumeric: true }, probe);
    };
    go();
    return () => {
      cancelled = true;
    };
  }, [probeModel, strategy, ratioIds, ensure]);

  // Whenever the user changes the shared feature settings, evaluate the
  // "current selection" for the active probe.
  const lastCurrent = useRef(null);
  useEffect(() => {
    const currentSig = `${sig}|${probeModel}`;
    const changed = lastCurrent.current !== null && lastCurrent.current !== currentSig;
    lastCurrent.current = currentSig;
    ensure({ features: settings.features, binNumeric: settings.binNumeric }, probeModel, { toast: changed });
  }, [sig, probeModel, settings.features, settings.binNumeric, ensure]);

  const statusFor = (row) => labRuns[row.key] || labRunsRef.current[row.key];
  const rawRow = rows.find((r) => r.kind === 'raw');
  const rawStatus = rawRow ? statusFor(rawRow) : null;
  const baseRow = rawStatus?.status === 'done' ? { sig: rawRow.sig, run: rawStatus.run } : null;

  const pendingRows = rows.filter((r) => !statusFor(r) || statusFor(r).status === 'error');

  const runAll = async () => {
    for (const r of rows) {
      const st = statusFor(r);
      if (!st || st.status === 'error') {
        await ensure(r.cfg, probeModel);
      }
    }
  };

  const currentRow = rows.find((r) => r.isCurrent);
  const currentStatus = currentRow ? statusFor(currentRow) : null;

  // Dynamic conclusions from the finished runs.
  const singleResults = rows
    .filter((r) => r.kind === 'single')
    .map((r) => ({ row: r, st: statusFor(r) }))
    .filter(({ st }) => st?.status === 'done');
  const binsRow = rows.find((r) => r.kind === 'bins');
  const binsStatus = binsRow ? statusFor(binsRow) : null;
  const baseAuc = baseRow ? baseRow.run.metrics.roc_auc.mean : null;
  const bestSingle = singleResults.length
    ? singleResults.reduce((best, cur) =>
        cur.st.run.metrics.roc_auc.mean > best.st.run.metrics.roc_auc.mean ? cur : best,
      )
    : null;
  const binsDelta =
    binsStatus?.status === 'done' && baseAuc != null ? binsStatus.run.metrics.roc_auc.mean - baseAuc : null;
  const currentDelta =
    currentStatus?.status === 'done' && baseAuc != null && currentRow
      ? currentStatus.run.metrics.roc_auc.mean - baseAuc
      : null;

  const validationLabel = (run) =>
    run ? (run.validation.kind === 'cv' ? `${run.validation.folds}-fold CV ROC-AUC` : 'Holdout ROC-AUC') : 'ROC-AUC';

  return (
    <div className="stage">
      <StageHeader
        num="04"
        kicker="Features & pipeline"
        title="Engineer signal — then wrap every step in one pipeline."
        lede="A feature is a hypothesis expressed as a column. Test it with cross-validation, keep it only if it earns its place, and chain every transformation inside a Pipeline so nothing leaks between folds."
      />

      <Card className="pad">
        <div className="card-kicker">
          <Layers size={14} /> Pipeline anatomy
        </div>
        <h3 className="card-title">One object, fitted inside every fold</h3>
        <div className="pipe-flow">
          <div className="pipe-node">
            <span className="pipe-step">Raw</span>
            <b>CSV row</b>
            <small>10 raw columns</small>
          </div>
          <ArrowRight size={16} className="pipe-arrow" />
          <div className="pipe-node">
            <span className="pipe-step">Clean</span>
            <b>FeatureEngineer</b>
            <small>{settings.features.length ? settings.features.join(' + ') : 'no ratios enabled'}</small>
          </div>
          <ArrowRight size={16} className="pipe-arrow" />
          <div className="pipe-node wide">
            <span className="pipe-step">ColumnTransformer</span>
            <div className="pipe-branches">
              <span className="branch blue">StandardScaler · numeric</span>
              <span className="branch violet">OneHotEncoder · categorical</span>
              <span className={cx('branch amber', settings.binNumeric ? 'on' : 'off')}>
                Quantile bins · {settings.binNumeric ? 'ON' : 'off'}
              </span>
            </div>
          </div>
          <ArrowRight size={16} className="pipe-arrow" />
          <div className="pipe-node accent">
            <span className="pipe-step">Estimator</span>
            <b>{probeLabel}</b>
            <small>predict_proba → risk score</small>
          </div>
        </div>

        <div className="grid cols-2 gap-md mt-md">
          <Callout tone="amber" title="Why the pipeline is not optional">
            If you scale or bin the full dataset before splitting, statistics from validation rows leak into training.
            Keeping every transformation inside one <Term id="pipeline">Pipeline</Term> means cross-validation clones
            the whole chain per fold — the scaler, encoder and binner only ever see that fold’s training rows. It also
            means the FastAPI endpoint can call one object on a raw row and get the same transformation back.
          </Callout>
          <Callout tone="blue" title="What each branch is for">
            <b>StandardScaler</b> puts numeric columns on comparable scales (needed by Logistic Regression, harmless
            for trees). <b>OneHotEncoder</b> turns each category into its own 0/1 column — no fake ordering like
            Male=1, Female=2. <b>Quantile bins</b> (optional) give linear models step-shaped columns so they can
            approximate the cliffs we saw in Stage 03.
          </Callout>
        </div>

        <Disclosure label="See the actual pipeline code" hint="Python · mirrors backend/engine/modeling.py">
          <div className="code-wrap">
            <CopyButton text={PIPELINE_CODE} label="Copy code" className="code-copy" />
            <pre className="code-block">
              <code>{PIPELINE_CODE}</code>
            </pre>
          </div>
        </Disclosure>
      </Card>

      <SectionTitle
        sub="Toggle a candidate feature or the binning switch, pick a probe model, and watch validation ROC-AUC respond. Every row is a real experiment on your current dataset strategy."
      >
        Feature lab — hypotheses, then evidence
      </SectionTitle>

      <div className="grid feature-lab-grid gap-md">
        <Card className="pad workbench">
          <div className="workbench-head">
            <div>
              <div className="card-kicker">
                <FlaskConical size={14} /> Workbench
              </div>
              <div className="workbench-sub">
                Shared with the Arena: whatever is on here becomes your feature set everywhere.
              </div>
            </div>
          </div>

          <div className="probe-row">
            <span className="probe-label">Probe model</span>
            <HoverPreview
              preview={
                <div className="cp-card">
                  <div className="cp-title">Why probe with two models?</div>
                  <p className="cp-text">
                    Logistic Regression is fast and sensitive to feature shape. HistGradientBoosting is the primary
                    candidate and can already find cliffs on its own. A feature that helps one may be useless to the
                    other.
                  </p>
                </div>
              }
            >
              <span className="probe-select">
                <Segmented
                  size="sm"
                  value={probeModel}
                  onChange={setProbeModel}
                  options={[
                    { value: 'logreg', label: 'Logistic Regression · fast' },
                    { value: 'hist_gb', label: 'HistGradientBoosting · slower' },
                  ]}
                />
              </span>
            </HoverPreview>
          </div>

          <div className="cand-list">
            {ratios.map((c) => {
              const on = settings.features.includes(c.id);
              return (
                <Spotlight key={c.id} className={cx('cand-card', on && 'on')}>
                  <div className="cand-top">
                    <div className="cand-name-group">
                      <span className="cand-name mono">{c.name}</span>
                      <Badge tone="slate">{c.label}</Badge>
                    </div>
                    <Switch checked={on} onChange={() => toggleFeature(c.id)} label={`Toggle ${c.name}`} />
                  </div>
                  <code className="cand-formula">{c.formula}</code>
                  <p className="cand-hypo">{c.hypothesis}</p>
                </Spotlight>
              );
            })}
            {binCandidate ? (
              <Spotlight className={cx('cand-card geometry', settings.binNumeric && 'on')}>
                <div className="cand-top">
                  <div className="cand-name-group">
                    <span className="cand-name">
                      <Sparkles size={13} /> {binCandidate.label}
                    </span>
                    <Badge tone="amber">not a ratio</Badge>
                  </div>
                  <Switch
                    checked={settings.binNumeric}
                    onChange={setBinNumeric}
                    label="Toggle threshold bins"
                  />
                </div>
                <code className="cand-formula">{binCandidate.formula}</code>
                <p className="cand-hypo">{binCandidate.hypothesis}</p>
              </Spotlight>
            ) : null}
          </div>

          <div className="workbench-foot">
            <span className="mono">
              {settings.features.length} ratio{settings.features.length === 1 ? '' : 's'}
              {settings.binNumeric ? ' + bins' : ''} · probe {probeModel === 'logreg' ? 'LogReg' : 'HistGB'}
            </span>
            <span className={cx('probe-status', currentStatus?.status || 'idle')}>
              {currentStatus?.status === 'running' ? (
                <>
                  <Spinner size={12} /> running CV…
                </>
              ) : currentStatus?.status === 'done' ? (
                <>
                  <CheckCircle2 size={13} /> current: {fixed(currentStatus.run.metrics.roc_auc.mean, 4)}
                </>
              ) : currentStatus?.status === 'error' ? (
                'run failed'
              ) : (
                'queued'
              )}
            </span>
          </div>
        </Card>

        <Card className="pad experiment-log">
          <div className="log-head">
            <div>
              <div className="card-kicker">
                <Braces size={14} /> Experiment log
              </div>
              <div className="workbench-sub">
                {probeLabel} on {meta.strategies.find((s) => s.id === strategy)?.label.toLowerCase()} data ·{' '}
                {strategy === 'clean_cohort' ? '5-fold stratified CV' : 'holdout'}
              </div>
            </div>
            {probeModel !== 'logreg' && pendingRows.length ? (
              <button type="button" className="btn ghost small" onClick={runAll}>
                <Play size={13} /> Run remaining ({pendingRows.length})
              </button>
            ) : null}
          </div>

          <div className="table-wrap">
            <table className="data log-table">
              <thead>
                <tr>
                  <th>Configuration</th>
                  <th className="num">ROC-AUC</th>
                  <th className="num">Δ vs raw</th>
                  <th className="num">F1</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const st = statusFor(row);
                  const done = st?.status === 'done';
                  const run = done ? st.run : null;
                  const verdict = done ? verdictFor({ ...row, run }, baseRow) : null;
                  const delta =
                    done && baseAuc != null ? run.metrics.roc_auc.mean - baseAuc : null;
                  return (
                    <tr key={row.sig} className={cx(row.isCurrent && 'current-row', done && 'done-row')}>
                      <td>
                        <div className="log-config">
                          {row.isCurrent ? <span className="log-marker" /> : null}
                          <span>{row.label}</span>
                        </div>
                        <div className="log-sub mono">
                          {row.cfg.features.length ? row.cfg.features.join(' + ') : row.cfg.binNumeric ? 'bins only' : 'raw columns only'}
                          {row.cfg.binNumeric ? ' + threshold bins' : ''}
                        </div>
                      </td>
                      <td className="num mono">
                        {done ? (
                          fixed(run.metrics.roc_auc.mean, 4)
                        ) : st?.status === 'running' ? (
                          <span className="row-running">
                            <Spinner size={12} /> fitting
                          </span>
                        ) : st?.status === 'error' ? (
                          <button type="button" className="link-btn" onClick={() => ensure(row.cfg, probeModel)}>
                            retry
                          </button>
                        ) : (
                          <button type="button" className="link-btn" onClick={() => ensure(row.cfg, probeModel)}>
                            <Play size={11} /> run
                          </button>
                        )}
                      </td>
                      <td className={cx('num mono', delta != null && delta > 0.01 && 'up', delta != null && delta < -0.002 && 'down')}>
                        {delta == null ? '—' : row.kind === 'raw' || row.sig === rawRow?.sig ? 'baseline' : signed(delta, 4)}
                      </td>
                      <td className="num mono">{done ? fixed(run.metrics.f1.mean, 4) : '—'}</td>
                      <td>
                        {verdict ? <Badge tone={verdict.tone}>{verdict.label}</Badge> : <span className="muted">pending</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="table-note">
            Verdict rule: a lift of <b>≥ +0.01 AUC</b> is a clear keep; within <b>±0.002</b> is noise; negative
            means drop. Full-batch runs use 5-fold CV (so ± reflects fold-to-fold variation); holdout strategies use
            the single given test file. Single-feature screens for slow probes run on demand (click “run” or “Run
            remaining”).
          </p>

          {baseRow ? (
            <div className="log-conclusion">
              {probeModel === 'logreg' ? (
                <>
                  <b>What the evidence says for Logistic Regression:</b> raw features sit at{' '}
                  <span className="mono">{fixed(baseAuc, 4)}</span>.{' '}
                  {bestSingle ? (
                    <>
                      The best single ratio (<code>{bestSingle.row.cfg.features[0]}</code>) moves it to{' '}
                      <span className="mono">{fixed(bestSingle.st.run.metrics.roc_auc.mean, 4)}</span> (
                      {signed(bestSingle.st.run.metrics.roc_auc.mean - baseAuc, 4)}) — real but tiny.{' '}
                    </>
                  ) : null}
                  {binsDelta != null ? (
                    <>
                      The <b>threshold bins</b> add <span className="mono">{signed(binsDelta, 4)}</span> AUC with no
                      new data — evidence that the linear model’s ceiling was boundary <i>shape</i>, not a lack of
                      ratios.
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <b>What the evidence says for HistGradientBoosting:</b> it already scores{' '}
                  <span className="mono">{fixed(baseAuc, 4)}</span> on raw columns.{' '}
                  {currentDelta != null && currentRow && !currentRow.cfg.features.length && !currentRow.cfg.binNumeric ? (
                    <>Your current raw-only selection matches the ceiling — the trees find the thresholds themselves.</>
                  ) : currentDelta != null ? (
                    <>
                      Your current selection changes validation AUC by{' '}
                      <span className="mono">{signed(currentDelta, 4)}</span>
                      {Math.abs(currentDelta) <= 0.002
                        ? ' — noise. The trees already find the thresholds themselves, so extra ratios are optional (keep them only if they are cheap and help other models too).'
                        : ' — a real movement worth understanding before you keep it.'}
                    </>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </Card>
      </div>

      <Reveal prompt="Look at the Logistic Regression rows: three ratio features add only a hair of AUC, while binning alone jumps much further. What does that tell you about the bottleneck?">
        <p>
          The bottleneck was never a shortage of columns — it was the <b>shape</b> of the decision boundary. A ratio
          is still a smooth linear term, so it cannot trace a cliff. Bins turn one numeric column into step functions,
          which is why the linear model jumps toward {binsDelta != null ? `${fixed((baseAuc ?? 0) + binsDelta, 3)} AUC` : 'the tree models'}.
          For tree ensembles, features that encode thresholds are redundant: they already split on them. That is the
          general lesson: <i>match the feature engineering to the weakness of the model family.</i>
        </p>
      </Reveal>

      <div className="grid cols-3 gap-md">
        <Card className="pad mini-rule">
          <div className="mini-rule-num">01</div>
          <div className="mini-rule-title">Ask “would I have this at prediction time?”</div>
          <p>A feature is only legal if it is known before the outcome. Anything recorded after churn — or derived from the label — is <Term id="leakage">leakage</Term>.</p>
        </Card>
        <Card className="pad mini-rule">
          <div className="mini-rule-num">02</div>
          <div className="mini-rule-title">Fit transformers inside the fold</div>
          <p>Wrap every step in a <Term id="pipeline">Pipeline</Term>. If a scaler or binner is fitted on all rows before splitting, validation rows influence training and your CV score becomes a lie.</p>
        </Card>
        <Card className="pad mini-rule">
          <div className="mini-rule-num">03</div>
          <div className="mini-rule-title">Keep a feature only if validation improves</div>
          <p>Compare against a <Term id="cv">cross-validation</Term> baseline, respect the fold-to-fold noise, and prefer the simpler model when the lift is not real.</p>
        </Card>
      </div>

      <Checkpoint
        id="features"
        question="You add a ratio feature and mean CV ROC-AUC rises from 0.9045 to 0.9061, while the fold-to-fold standard deviation is ±0.004. What should you do?"
        options={[
          'Ship it — any increase in CV ROC-AUC proves the feature carries signal.',
          'The lift is inside fold-to-fold noise. Treat it as unproven: keep it only if it is cheap, sensible and consistently helps; otherwise the simpler model wins.',
          'Add more ratios until CV ROC-AUC reaches 1.0.',
          'Switch the metric to accuracy so the improvement looks bigger.',
        ]}
        correct={1}
        explanation="A +0.0016 mean with ±0.004 fold std is a coin flip across folds. Cross-validation reports an uncertainty, not just a mean — respect both. Notice where the real lift came from: threshold bins added multiple AUC points by fixing boundary geometry, not by piling on ratios."
        wrongHint="Compare the size of the gain with the fold-to-fold standard deviation. Is +0.0016 distinguishable from luck?"
      />

      <PageNav current="features" />
    </div>
  );
}
