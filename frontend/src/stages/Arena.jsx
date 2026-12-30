import { useMemo, useRef, useState } from 'react';
import {
  Play,
  Trophy,
  Timer,
  HardDrive,
  Crown,
  ArrowRight,
  CircleCheck,
  TriangleAlert,
  Info,
  RotateCcw,
  Gauge,
} from 'lucide-react';
import { useLab, navigateTo } from '../state.jsx';
import {
  StageHeader,
  Card,
  Callout,
  Checkpoint,
  PageNav,
  Badge,
  SectionTitle,
  Spinner,
  ErrorNote,
} from '../components/ui.jsx';
import { toast, Term, HoverPreview } from '../components/interactive.jsx';
import {
  ChartFrame,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ChartTip,
  AXIS,
  GRID,
  COLORS,
} from '../components/charts.jsx';
import { pct, int, fixed, kbSize, ms, cx, round5, gapTone, gapLabel, signed, settingsSig } from '../lib/format.js';

function gapMeaning(run) {
  const gap = run.overfitGap ?? 0;
  const train = run.trainMetrics.roc_auc;
  const val = run.metrics.roc_auc.mean;
  if (Math.abs(gap) < 0.01) {
    return `Train ${fixed(train, 4)} ≈ validation ${fixed(val, 4)}. No meaningful gap: the model is not memorising — what it scores is what it generalises.`;
  }
  if (gap > 0.05 && run.validation.kind === 'holdout') {
    return `Train ${fixed(train, 4)} vs validation ${fixed(val, 4)}: a ${fixed(gap, 3)} collapse. The model learned patterns that do not survive on the holdout data.`;
  }
  if (gap > 0.05) return `Train ${fixed(train, 4)} vs validation ${fixed(val, 4)}: high variance — the model memorised training rows. Regularise (shallower trees, higher min_samples_leaf) before trusting it.`;
  return `A modest ${fixed(gap, 3)} gap — worth watching, but the model still generalises.`;
}

export default function Arena() {
  const { meta, overview, settings, state, sig, currentRuns, winnerInfo, runModel, runFor, setInspectModel } = useLab();
  const rawTrain = overview?.files?.train;
  const rawTest = overview?.files?.test;
  const mergedRows = rawTrain && rawTest ? rawTrain.rows + rawTest.rows - (rawTrain.blankRows || 0) : null;
  const trainShare =
    rawTrain && rawTest ? Math.round((rawTrain.rows / (rawTrain.rows + rawTest.rows)) * 100) : null;
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});
  const [runAll, setRunAll] = useState({ active: false, current: null, done: 0, total: 0 });
  const busyRef = useRef({});
  const models = meta.arenaModels;
  const strategyMeta = meta.strategies.find((s) => s.id === settings.strategy);

  const runOne = async (cfg, modelId, opts = {}) => {
    if (busyRef.current[modelId]) return null;
    busyRef.current[modelId] = true;
    setBusy((prev) => ({ ...prev, [modelId]: true }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[modelId];
      return next;
    });
    try {
      const run = await runModel(cfg, modelId);
      if (!opts.silent) {
        toast(`${run.model.short} ready · ${run.validation.label} ROC-AUC ${fixed(run.metrics.roc_auc.mean, 4)}`, 'teal');
      }
      return run;
    } catch (err) {
      setErrors((prev) => ({ ...prev, [modelId]: err.message }));
      return null;
    } finally {
      busyRef.current[modelId] = false;
      setBusy((prev) => ({ ...prev, [modelId]: false }));
    }
  };

  const runAllModels = async () => {
    const cfg = { ...settings };
    const pending = models.filter((m) => !runFor(cfg, m.id));
    if (!pending.length || runAll.active) return;
    setRunAll({ active: true, current: pending[0].id, done: 0, total: pending.length });
    const finished = [];
    for (let i = 0; i < pending.length; i += 1) {
      setRunAll({ active: true, current: pending[i].id, done: i, total: pending.length });
      const run = await runOne(cfg, pending[i].id, { silent: true });
      if (run) finished.push(run);
    }
    setRunAll({ active: false, current: null, done: pending.length, total: pending.length });
    if (finished.length) {
      const best = [...finished].sort((a, b) =>
        round5(b.metrics.roc_auc.mean) - round5(a.metrics.roc_auc.mean) ||
        b.metrics.roc_auc.mean - a.metrics.roc_auc.mean ||
        (a.latencyMs ?? 1e9) - (b.latencyMs ?? 1e9),
      )[0];
      toast(`Arena complete · leader ${best.model.short} at ${fixed(best.metrics.roc_auc.mean, 4)} ROC-AUC`, 'teal');
    }
  };

  const rows = useMemo(() => {
    const list = models
      .map((m) => currentRuns[m.id])
      .filter(Boolean)
      .map((run) => ({ ...run, _tieKey: round5(run.metrics.roc_auc.mean) }));
    list.sort((a, b) => {
      if (b._tieKey !== a._tieKey) return b._tieKey - a._tieKey;
      const exact = (b.metrics.roc_auc.mean ?? 0) - (a.metrics.roc_auc.mean ?? 0);
      if (Math.abs(exact) > 1e-12) return exact;
      if ((a.latencyMs ?? 1e9) !== (b.latencyMs ?? 1e9)) return (a.latencyMs ?? 1e9) - (b.latencyMs ?? 1e9);
      return (a.artifactKB ?? 1e12) - (b.artifactKB ?? 1e12);
    });
    return list;
  }, [models, currentRuns]);

  const winner = winnerInfo?.winner || null;
  const winnerId = winner?.model?.id;
  const runnerUp = rows.find((r) => r.model.id !== winnerId) || null;
  const pendingCount = models.filter((m) => !currentRuns[m.id]).length;
  const totalDone = rows.length;
  const run = (id) => currentRuns[id];

  const lr = run('logreg');
  const rf = run('random_forest');
  const dt = run('decision_tree');
  const nb = run('gaussian_nb');
  const bestModel = winner;
  const bestIsTree = bestModel && ['hist_gb', 'xgboost', 'random_forest', 'decision_tree'].includes(bestModel.model.id);
  const valLabel = winner?.validation?.label || (settings.strategy === 'clean_cohort' ? '5-fold stratified CV' : 'Holdout');
  const featureSummary = settings.features.length ? settings.features.join(' + ') : 'raw features only';
  const tie = winner && runnerUp && round5(winner.metrics.roc_auc.mean) === round5(runnerUp.metrics.roc_auc.mean);

  const chartData = rows
    .slice()
    .sort((a, b) => (b.metrics.roc_auc.mean ?? 0) - (a.metrics.roc_auc.mean ?? 0))
    .map((r) => ({
      name: r.model.short,
      Train: r.trainMetrics.roc_auc,
      Validation: r.metrics.roc_auc.mean,
    }));

  const maxKB = Math.max(...rows.map((r) => r.artifactKB || 1), 1);
  const maxMs = Math.max(...rows.map((r) => r.latencyMs || 1), 1);
  const logW = (kb) => Math.max(4, (Math.log10(kb + 1) / Math.log10(maxKB + 1)) * 100);

  return (
    <div className="stage">
      <StageHeader
        num="05"
        kicker="Model arena"
        title="Now — and only now — run the candidates."
        lede="Same pipeline, same folds, same features: swap only the classifier. The goal is not one big score — it is four questions answered together: does it generalise, does it beat the baseline, what does it cost to serve, and is the difference real?"
      />

      <Card className="pad config-strip">
        <div className="config-cells">
          <div className="config-cell">
            <span className="config-key">Dataset</span>
            <span className="config-val">
              {strategyMeta?.label} <small>· {strategyMeta?.tagline}</small>
            </span>
            <button type="button" className="link-btn" onClick={() => navigateTo('trust')}>
              change
            </button>
          </div>
          <div className="config-cell">
            <span className="config-key">Features</span>
            <span className="config-val mono">{featureSummary}{settings.binNumeric ? ' + bins' : ''}</span>
            <button type="button" className="link-btn" onClick={() => navigateTo('features')}>
              change
            </button>
          </div>
          <div className="config-cell">
            <span className="config-key">Validation</span>
            <span className="config-val">
              {settings.strategy === 'clean_cohort'
                ? '5-fold stratified CV on 80% + untouched 20% holdout'
                : settings.strategy === 'original_split'
                  ? 'Holdout = the given testing-master.csv'
                  : 'Holdout = stratified 20% of the merged files'}
            </span>
          </div>
        </div>
        <div className="config-actions">
          {runAll.active ? (
            <div className="runall-progress">
              <div className="runall-top">
                <span>
                  <Spinner size={13} /> Running {models.find((m) => m.id === runAll.current)?.short || '…'} ·{' '}
                  {runAll.done + 1} / {runAll.total}
                </span>
                <span className="mono">{Math.round((runAll.done / Math.max(1, runAll.total)) * 100)}%</span>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill animated"
                  style={{ width: `${(runAll.done / Math.max(1, runAll.total)) * 100}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={runAllModels}
              disabled={pendingCount === 0 || runAll.active}
            >
              {pendingCount === 0 ? (
                <>
                  <CircleCheck size={15} /> All {models.length} models fitted
                </>
              ) : (
                <>
                  <Play size={15} /> Run {pendingCount === models.length ? 'all 6 models' : `remaining ${pendingCount}`}
                </>
              )}
            </button>
          )}
          {pendingCount === 0 ? (
            <button type="button" className="btn ghost small" onClick={() => navigateTo('errors')}>
              Next: read the mistakes <ArrowRight size={14} />
            </button>
          ) : null}
        </div>
      </Card>

      {settings.strategy === 'original_split' ? (
        <Callout tone="amber" title="Honest benchmark mode — the two files do not share a rulebook">
          You are fitting on training-master.csv and scoring on testing-master.csv exactly as given. This is the
          evaluation a real deployment faces. Watch the gap between Train and Validation AUC: if drift is as strong as
          Stage 02 showed, the models will look brilliant in training and fall apart on the given test file. No
          hyperparameter can repair a changed rulebook — that is the lesson. Switch back to <b>Clean cohort</b> on the
          Trust Check stage to build the usable app.
        </Callout>
      ) : null}
      {settings.strategy === 'merged' ? (
        <Callout tone="violet" title="Merged mode — large, comfortable, and quietly compromised">
          Both files are concatenated ({mergedRows != null ? int(mergedRows) : '…'} rows after the blank line is
          dropped) and re-split 80/20. Validation here is the holdout only - repeated cross-validation on 400k+ rows
          is too slow for the lab. Scores will look strong partly because the merged set blends two rulebooks and{' '}
          {trainShare != null ? `${trainShare}%` : '…'} of rows come from the rule-heavy training file. Useful to
          feel how merging inflates confidence; not the dataset to ship.
        </Callout>
      ) : null}
      {settings.strategy === 'clean_cohort' && pendingCount > 0 ? (
        <Callout tone="blue" title="Heads-up on timing">
          First runs are real fits: HistGradientBoosting / XGBoost take roughly 15–25 s for 5-fold CV plus a final fit;
          Random Forest is similar and builds a ~9 MB artifact. Results are cached, so every later visit is instant.
          You can also run models one at a time below.
        </Callout>
      ) : null}

      <div className="arena-grid">
        {models.map((m) => {
          const r = currentRuns[m.id];
          const isBusy = busy[m.id] || (runAll.active && runAll.current === m.id);
          const err = errors[m.id];
          const isWinner = winnerId === m.id;
          const tone = m.tone;
          return (
            <Card spotlight key={m.id} className={cx('arena-card', `tone-${tone}`, isWinner && 'winner', r && 'fitted')}>
              <div className="arena-top">
                <div>
                  <div className="arena-name">
                    {m.name}
                    {isWinner ? (
                      <span className="crown" title="Arena leader for your current setup">
                        <Crown size={13} /> leader
                      </span>
                    ) : null}
                  </div>
                  <div className="arena-family">{m.family}</div>
                </div>
                <Badge tone={tone}>{m.role}</Badge>
              </div>
              <p className="arena-about">{m.about}</p>
              <div className="arena-expect">
                <Info size={13} />
                <span>{m.expect}</span>
              </div>

              {r ? (
                <>
                  <div className="arena-metrics">
                    <div className="arena-metric big">
                      <span>ROC-AUC</span>
                      <b className="mono">{fixed(r.metrics.roc_auc.mean, 4)}</b>
                      <small>
                        {r.metrics.roc_auc.std != null ? `± ${fixed(r.metrics.roc_auc.std, 4)} · ` : ''}
                        {r.validation.kind === 'cv' ? `${r.validation.folds}-fold CV` : 'holdout'}
                      </small>
                    </div>
                    <div className="arena-metric">
                      <span>F1</span>
                      <b className="mono">{fixed(r.metrics.f1.mean, 3)}</b>
                    </div>
                    <div className="arena-metric">
                      <span>Recall</span>
                      <b className="mono">{fixed(r.metrics.recall.mean, 3)}</b>
                    </div>
                    <div className="arena-metric">
                      <span>Gap</span>
                      <b className={cx('mono', `txt-${gapTone(r.overfitGap)}`)}>{fixed(r.overfitGap, 4)}</b>
                    </div>
                  </div>
                  <div className="arena-cost">
                    <HoverPreview
                      preview={
                        <div className="cp-card">
                          <div className="cp-title">Cost of serving {m.short}</div>
                          <div className="cp-row">
                            <span>Artifact on disk</span>
                            <b className="mono">{kbSize(r.artifactKB)}</b>
                          </div>
                          <div className="cp-row">
                            <span>Single-row latency</span>
                            <b className="mono">{ms(r.latencyMs)}</b>
                          </div>
                          <div className="cp-row">
                            <span>Fit time (final)</span>
                            <b className="mono">{fixed(r.dataset.fitSeconds, 2)} s</b>
                          </div>
                          <div className="cp-row">
                            <span>CV time</span>
                            <b className="mono">{r.validation.kind === 'cv' ? `${fixed(r.dataset.cvSeconds, 1)} s` : '—'}</b>
                          </div>
                        </div>
                      }
                    >
                      <span className="cost-pill">
                        <HardDrive size={12} /> {kbSize(r.artifactKB)}
                      </span>
                    </HoverPreview>
                    <HoverPreview
                      preview={
                        <div className="cp-card">
                          <div className="cp-title">What the numbers mean</div>
                          <p className="cp-text">
                            Latency is the median wall-clock time for one raw customer row through the whole pipeline
                            (transform + predict), warm process. Artifact size is the uncompressed joblib file the API
                            loads.
                          </p>
                        </div>
                      }
                    >
                      <span className="cost-pill">
                        <Timer size={12} /> {ms(r.latencyMs)}
                      </span>
                    </HoverPreview>
                    <span className={cx('cost-pill', `txt-${gapTone(r.overfitGap)}`)}>
                      <Gauge size={12} /> {gapLabel(r.overfitGap)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="arena-empty">
                  {isBusy ? (
                    <span className="row-running">
                      <Spinner size={14} /> fitting {m.id === 'hist_gb' || m.id === 'xgboost' || m.id === 'random_forest' ? '5 folds + final model…' : '…'}
                    </span>
                  ) : (
                    <span className="muted">{m.keep_reason}</span>
                  )}
                </div>
              )}

              {err ? <ErrorNote error={err} onRetry={() => runOne(settings, m.id)} title="Run failed" /> : null}

              <div className="arena-foot">
                {r ? (
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      setInspectModel(sig, m.id);
                      navigateTo('errors');
                    }}
                  >
                    Inspect errors <ArrowRight size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={() => runOne(settings, m.id)}
                    disabled={isBusy || runAll.active}
                  >
                    {isBusy ? (
                      <>
                        <Spinner size={13} /> Running…
                      </>
                    ) : (
                      <>
                        <Play size={13} /> Run {m.short}
                      </>
                    )}
                  </button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {rows.length > 0 ? (
        <>
          <SectionTitle
            sub={`Sorted by ${valLabel} ROC-AUC. The winner is chosen by rounded validation AUC, then lower single-row latency, then smaller artifact — never by training score.`}
            right={
              <Badge tone="teal" dot>
                {totalDone} / {models.length} models compared
              </Badge>
            }
          >
            Leaderboard
          </SectionTitle>
          <Card className="table-card">
            <div className="table-wrap">
              <table className="data leaderboard">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Model</th>
                    <th className="num">Val ROC-AUC</th>
                    <th className="num">Train AUC</th>
                    <th>Train − Val gap</th>
                    <th className="num">F1</th>
                    <th className="num">Recall</th>
                    <th className="num">Precision</th>
                    <th className="num">Fit time</th>
                    <th className="num">1-row latency</th>
                    <th className="num">Artifact</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const isWinner = r.model.id === winnerId;
                    return (
                      <tr key={r.model.id} className={cx(isWinner && 'winner-row')}>
                        <td className="mono">{i + 1}</td>
                        <td>
                          <div className="lb-model">
                            {isWinner ? <Crown size={14} className="crown-icon" /> : null}
                            <span>{r.model.name}</span>
                          </div>
                          <div className="lb-family">{r.model.family}</div>
                        </td>
                        <td className="num mono strong">
                          {fixed(r.metrics.roc_auc.mean, 4)}
                          {r.metrics.roc_auc.std != null ? (
                            <span className="muted small"> ± {fixed(r.metrics.roc_auc.std, 4)}</span>
                          ) : null}
                        </td>
                        <td className="num mono">{fixed(r.trainMetrics.roc_auc, 4)}</td>
                        <td>
                          <Badge tone={gapTone(r.overfitGap)}>
                            {signed(r.overfitGap, 4)} · {gapLabel(r.overfitGap)}
                          </Badge>
                        </td>
                        <td className="num mono">{fixed(r.metrics.f1.mean, 4)}</td>
                        <td className="num mono">{fixed(r.metrics.recall.mean, 4)}</td>
                        <td className="num mono">{fixed(r.metrics.precision.mean, 4)}</td>
                        <td className="num mono">
                          {r.validation.kind === 'cv'
                            ? `${fixed(r.dataset.cvSeconds + r.dataset.fitSeconds, 1)} s`
                            : `${fixed(r.dataset.fitSeconds, 1)} s`}
                        </td>
                        <td className="num mono">{ms(r.latencyMs)}</td>
                        <td className="num mono">{kbSize(r.artifactKB)}</td>
                        <td>
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => {
                              setInspectModel(sig, r.model.id);
                              navigateTo('errors');
                            }}
                          >
                            inspect →
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="table-note">
              <b>Beat the baseline:</b> did a non-linear model lift {valLabel} ROC-AUC over Logistic Regression?{' '}
              <b>Gap:</b> train AUC minus validation AUC — large gaps mean memorising, not learning.{' '}
              <b>Fit time</b> is CV + final fit (holdout strategies show the single fit). <b>Latency</b> is the median
              time for one raw row through the full pipeline in a warm process. Hover the cost pills on each card for
              the full breakdown.
            </p>
          </Card>

          <div className="grid cols-2 gap-md">
            <ChartFrame
              title="Training vs validation ROC-AUC"
              sub="A tall amber bar with a short teal bar is a warning: the model only looks good on data it has seen."
              height={290}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 14, left: 0, bottom: 4 }} barGap={5}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="name" {...AXIS} tick={{ fill: COLORS.axis, fontSize: 11 }} interval={0} />
                  <YAxis domain={[0.5, 1]} ticks={[0.5, 0.625, 0.75, 0.875, 1]} {...AXIS} width={46} tickFormatter={(v) => v.toFixed(2)} />
                  <Tooltip
                    cursor={{ fill: 'rgba(0,59,27,0.045)' }}
                    content={<ChartTip format={(v) => fixed(v, 4)} />}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, color: COLORS.axis }} iconType="circle" iconSize={8} />
                  <Bar dataKey="Train" fill={COLORS.amber} radius={[4, 4, 0, 0]} maxBarSize={30} />
                  <Bar dataKey="Validation" fill={COLORS.teal} radius={[4, 4, 0, 0]} maxBarSize={30} />
                </BarChart>
              </ResponsiveContainer>
            </ChartFrame>

            <Card className="pad">
              <div className="chart-head">
                <div>
                  <div className="chart-title">The bill for complexity</div>
                  <div className="chart-sub">
                    Artifact size (log scale) and single-row latency. At equal AUC, the cheaper model wins.
                  </div>
                </div>
              </div>
              <div className="cost-chart">
                {rows.map((r) => (
                  <HoverPreview
                    key={r.model.id}
                    block
                    preview={
                      <div className="cp-card">
                        <div className="cp-title">{r.model.name}</div>
                        <div className="cp-row">
                          <span>Artifact</span>
                          <b className="mono">{kbSize(r.artifactKB)}</b>
                        </div>
                        <div className="cp-row">
                          <span>1-row latency</span>
                          <b className="mono">{ms(r.latencyMs)}</b>
                        </div>
                        <div className="cp-row">
                          <span>Val ROC-AUC</span>
                          <b className="mono">{fixed(r.metrics.roc_auc.mean, 4)}</b>
                        </div>
                      </div>
                    }
                  >
                    <div className="cost-row">
                      <div className="cost-name">{r.model.short}</div>
                      <div className="cost-bars">
                        <div className="cost-bar-line">
                          <span className="cost-bar-label">size</span>
                          <div className="cost-track">
                            <div className="cost-fill teal" style={{ width: `${logW(r.artifactKB)}%` }} />
                          </div>
                          <span className="cost-val mono">{kbSize(r.artifactKB)}</span>
                        </div>
                        <div className="cost-bar-line">
                          <span className="cost-bar-label">1-row</span>
                          <div className="cost-track">
                            <div className="cost-fill blue" style={{ width: `${Math.max(4, (r.latencyMs / maxMs) * 100)}%` }} />
                          </div>
                          <span className="cost-val mono">{ms(r.latencyMs)}</span>
                        </div>
                      </div>
                    </div>
                  </HoverPreview>
                ))}
              </div>
              <p className="table-note">
                Hover a row for the full numbers. Artifact bars use a log scale so 5 KB and 9 MB can share one axis;
                latency bars are linear to the slowest model.
              </p>
            </Card>
          </div>

          <SectionTitle sub="These notes are assembled from the runs above — switch dataset or features and they update.">
            What the arena just told you
          </SectionTitle>
          <div className="stack">
            {tie && winner && runnerUp ? (
              <Callout tone="teal" title="Photo finish — decided by exact AUC, then serving cost">
                <b>{winner.model.short}</b> and <b>{runnerUp.model.short}</b> both round to{' '}
                <span className="mono">{fixed(winner.metrics.roc_auc.mean, 4)}</span> at four decimals. At six decimals{' '}
                {winner.model.short} leads {fixed(winner.metrics.roc_auc.mean, 6)} to{' '}
                {fixed(runnerUp.metrics.roc_auc.mean, 6)} — effectively a statistical tie. The tie-break rule is
                engineering, not statistics: lower single-row latency first, then the smaller artifact (
                {kbSize(winner.artifactKB)} vs {kbSize(runnerUp.artifactKB)}; {ms(winner.latencyMs)} vs{' '}
                {ms(runnerUp.latencyMs)}). Either is a defensible pick.
              </Callout>
            ) : null}

            {lr && bestModel ? (
              <Callout tone="blue" title="Baseline vs field — how much is non-linear geometry worth?">
                Logistic Regression reaches <b>{fixed(lr.metrics.roc_auc.mean, 4)}</b> validation ROC-AUC (train{' '}
                {fixed(lr.trainMetrics.roc_auc, 4)}, gap {signed(lr.overfitGap, 4)}). {Math.abs(lr.overfitGap) < 0.01 ? 'Train and validation agree, so its ceiling is bias — the straight boundary under-fits.' : 'Watch its gap as well.'}{' '}
                {bestIsTree ? (
                  <>
                    {' '}
                    <b>{bestModel.model.short}</b> reaches <b>{fixed(bestModel.metrics.roc_auc.mean, 4)}</b> — a lift of{' '}
                    <span className="mono">{signed(bestModel.metrics.roc_auc.mean - lr.metrics.roc_auc.mean, 4)}</span>{' '}
                    AUC. That is the value of matching the model’s geometry to the cliffs we diagnosed in Stage 03.
                  </>
                ) : null}
              </Callout>
            ) : null}

            {bestModel ? (
              <Callout tone={Math.abs(bestModel.overfitGap) < 0.01 ? 'teal' : 'amber'} title={`Is the leader over-fitting? Gap check for ${bestModel.model.short}`}>
                {gapMeaning(bestModel)}
                {runnerUp ? (
                  <>
                    {' '}
                    The runner-up, {runnerUp.model.name}, shows gap {signed(runnerUp.overfitGap, 4)} ({gapLabel(runnerUp.overfitGap)}).
                  </>
                ) : null}
              </Callout>
            ) : null}

            {rf && bestModel && rf.model.id !== bestModel.model.id ? (
              <Callout tone="violet" title="Same accuracy is not the same model">
                Random Forest validates at {fixed(rf.metrics.roc_auc.mean, 4)} AUC — close to the leader — but its
                artifact is {kbSize(rf.artifactKB)} versus {kbSize(bestModel.artifactKB)} for {bestModel.model.short},
                and single-row inference is {ms(rf.latencyMs)} versus {ms(bestModel.latencyMs)}. Hundreds of deep trees
                have to be stored and evaluated; a compact boosted ensemble does the same job for a fraction of the
                deployment cost. When quality ties, choose the cheaper serving bill.
              </Callout>
            ) : null}

            {nb && lr ? (
              <Callout tone="rose" title="Gaussian Naive Bayes — the EDA prediction confirmed">
                Naive Bayes lands at {fixed(nb.metrics.roc_auc.mean, 4)} AUC, below even Logistic Regression
                ({fixed(lr.metrics.roc_auc.mean, 4)}) and behind the tree ensembles by a wide margin. Its assumptions —
                bell-shaped independent features and calibrated probabilities — are simply wrong for this data. The
                elimination board was right to drop it before any fit.
              </Callout>
            ) : null}

            {dt && bestModel && dt.model.id !== bestModel.model.id ? (
              <Callout tone="amber" title="The single tree: great debugging tool, slightly behind the ensembles">
                A depth-5 Decision Tree already reaches {fixed(dt.metrics.roc_auc.mean, 4)} AUC with a {kbSize(dt.artifactKB)}{' '}
                artifact — the cliffs are that learnable. But it trails {bestModel.model.short} (
                {fixed(bestModel.metrics.roc_auc.mean, 4)}) and its leaf probabilities are coarse: useful for reading
                the top rules, not the best final scorer.
              </Callout>
            ) : null}

            {settings.strategy !== 'clean_cohort' && winner && Math.abs(winner.overfitGap) > 0.05 ? (
              <Callout tone="rose" title="Drift, not ordinary over-fitting">
                {winner.model.short} scores {fixed(winner.trainMetrics.roc_auc, 4)} AUC on its training data and{' '}
                {fixed(winner.metrics.roc_auc.mean, 4)} on the {winner.validation.kind === 'cv' ? 'validation folds' : 'held-out data'} — a gap
                of {signed(winner.overfitGap, 4)}. With {settings.strategy === 'original_split' ? 'the original split, the rulebook itself changed between files' : 'merged data, the model is partly memorising which rulebook a row came from'}, so
                regularising will not fix this. The honest score is the lower one; distrust the higher.
              </Callout>
            ) : null}
          </div>
        </>
      ) : (
        <Card className="pad empty-arena">
          <div className="empty-arena-icon">
            <Trophy size={22} />
          </div>
          <div>
            <div className="card-title">No models fitted for this setup yet</div>
            <p className="body-text">
              Press <b>Run all 6 models</b> above, or start with <b>Run LogReg</b> on its card to set the baseline in a
              couple of seconds. Every run uses exactly the dataset and feature set shown in the config strip.
            </p>
          </div>
        </Card>
      )}

      <Checkpoint
        id="arena"
        question="Model A: validation ROC-AUC 0.999, artifact 11 MB, 66 ms per single-row score. Model B: validation ROC-AUC 0.999, artifact 0.5 MB, 18 ms per score. Which do you ship?"
        options={[
          'Model A — if two models tie on AUC, the one with more trees is always more reliable.',
          'Model B — quality is effectively tied, and it costs far less to store, load and serve. Confirm with the untouched holdout, then tune the decision threshold.',
          'Neither — delete both and keep the Decision Tree because it is the smallest.',
          'Model A — a larger artifact means more capacity, which must help on unseen data.',
        ]}
        correct={1}
        explanation="When validation AUC ties at this precision, the tie-break is engineering: artifact size drives cold-start and memory, latency drives API experience and cost. Model B is the same quality for a fraction of the serving bill. Next you confirm on the holdout and turn probabilities into decisions using the cost of mistakes."
        wrongHint="Re-read the gap and cost columns: both models already generalise equally well. What else differs between them?"
      />

      <PageNav current="arena" />
    </div>
  );
}
