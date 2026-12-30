import { useEffect, useMemo, useState } from 'react';
import {
  SlidersHorizontal,
  DollarSign,
  Scale,
  TriangleAlert,
  ArrowDownRight,
  ArrowUpRight,
  Target,
  Gauge,
  Info,
  Sparkles,
  CircleDollarSign,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab } from '../state.jsx';
import {
  StageHeader,
  Card,
  Callout,
  Checkpoint,
  PageNav,
  Stat,
  Badge,
  SectionTitle,
  Loading,
  ErrorNote,
  Segmented,
} from '../components/ui.jsx';
import { Term, HoverPreview, toast } from '../components/interactive.jsx';
import {
  ChartFrame,
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  AXIS,
  GRID,
  COLORS,
} from '../components/charts.jsx';
import { pct, fixed, int, cx, signed, clamp } from '../lib/format.js';

const SWEEP_TICKS = [0.1, 0.3, 0.5, 0.7, 0.9];

function money(x) {
  if (x == null) return '—';
  const v = Math.round(Number(x));
  if (Math.abs(v) >= 1000000) return `$${(v / 1000000).toFixed(2)}M`;
  if (Math.abs(v) >= 10000) return `$${(v / 1000).toFixed(1)}k`;
  return `$${v.toLocaleString()}`;
}

function moneyFull(x) {
  if (x == null) return '—';
  return `$${Math.round(Number(x)).toLocaleString()}`;
}

function defaultModelFor(state, sig, strategy, winnerInfo) {
  const remembered = state.inspectModels[sig];
  if (remembered) return remembered;
  if (strategy === 'clean_cohort') return 'logreg';
  return winnerInfo?.winner?.model?.id || 'hist_gb';
}

function CostTip({ active, payload, label, fnCost, fpCost }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">Threshold {Number(row.t).toFixed(2)}</div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.rose }} />
        <span className="tip-name">Expected cost</span>
        <span className="tip-val">{moneyFull(row.cost)}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.amber }} />
        <span className="tip-name">Missed churners · {int(row.fn)}</span>
        <span className="tip-val">{moneyFull(row.fn * fnCost)}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.blue }} />
        <span className="tip-name">False alarms · {int(row.fp)}</span>
        <span className="tip-val">{moneyFull(row.fp * fpCost)}</span>
      </div>
      <div className="chart-tip-foot">
        Recall {pct(row.recall)} · precision {pct(row.precision)} · {int(row.flagged)} flagged
      </div>
    </div>
  );
}

function PrfTip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">Threshold {Number(label).toFixed(2)}</div>
      {payload.map((p) => (
        <div className="chart-tip-row" key={p.dataKey}>
          <span className="tip-dot" style={{ background: p.color || p.stroke }} />
          <span className="tip-name">{p.name}</span>
          <span className="tip-val">{pct(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

function CurveTip({ active, payload, label, xName, yName }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-row">
        <span className="tip-name">{xName}</span>
        <span className="tip-val">{fixed(row.x, label === 'pr' ? 4 : 3)}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-name">{yName}</span>
        <span className="tip-val">{fixed(row.y, 4)}</span>
      </div>
      {row.note ? <div className="chart-tip-foot">{row.note}</div> : null}
    </div>
  );
}

function CalibrationTip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">
        Decile {row.decile} · {int(row.count)} customers
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.blue }} />
        <span className="tip-name">Mean predicted risk</span>
        <span className="tip-val">{pct(row.meanPred)}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.teal }} />
        <span className="tip-name">Actual churn rate</span>
        <span className="tip-val">{pct(row.actualRate)}</span>
      </div>
      <div className="chart-tip-foot">
        Score range {pct(row.minPred)} – {pct(row.maxPred)}
      </div>
    </div>
  );
}

export default function Threshold() {
  const { meta, settings, state, sig, winnerInfo, setInspectModel, setThreshold, setCosts } = useLab();
  const [evalData, setEvalData] = useState(null);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);

  const models = meta.arenaModels;
  const selected = defaultModelFor(state, sig, settings.strategy, winnerInfo);
  const modelMeta = models.find((m) => m.id === selected) || models[0];
  const fnCost = Number(state.costs.fn) || 0;
  const fpCost = Number(state.costs.fp) || 0;
  const rawT = state.thresholds[sig];
  const threshold = clamp(Math.round((rawT ?? 0.5) * 100) / 100, 0.05, 0.95);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .evaluate(settings, selected)
      .then((res) => {
        if (!cancelled) setEvalData({ ...res, _sig: sig });
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, selected, nonce]);

  const headers = (
    <StageHeader
      num="07"
      kicker="Threshold & cost"
      title="A probability is not a decision. Price the mistakes, then pick the cut-off."
      lede="The model outputs a risk score for every customer. You still have to decide who gets a retention offer. That decision is a threshold — and the right threshold comes from what each mistake costs, not from a default of 0.50."
    />
  );

  if (error) {
    return (
      <div className="stage">
        {headers}
        <ErrorNote error={error} onRetry={() => setNonce((n) => n + 1)} title="Could not load the evaluation" />
      </div>
    );
  }

  const fresh = evalData && evalData._sig === sig && evalData.model?.id === selected;
  if (!fresh) {
    return (
      <div className="stage">
        {headers}
        <Card className="pad eval-loading-card">
          <Loading
            label={`Scoring the holdout with ${modelMeta.name} and building the cost curve…`}
            sub="One row of the threshold sweep per 0.01 step, plus ROC, precision–recall and calibration deciles."
          />
        </Card>
      </div>
    );
  }

  const sweep = evalData.thresholdSweep;
  const m = evalData.metricsAt05;
  const sat = evalData.isSaturated;
  // Saturated = few uncertain scores AND near-perfect ranking. On a drifted split
  // a model can be confident and badly wrong; its curve is still worth reading.
  const saturated = sat && sat.shareUncertain < sat.threshold && m.roc_auc >= 0.995;

  // Pre-compute cost for every threshold using the user's cost of mistakes.
  const costed = sweep.map((row) => ({
    ...row,
    cost: row.fn * fnCost + row.fp * fpCost,
  }));
  const idx = clamp(Math.round(threshold * 100) - 1, 0, costed.length - 1);
  const cur = costed[idx];

  const optimal = costed.reduce((best, row) => (row.cost < best.cost ? row : best), costed[0]);
  const maxF1Row = costed.reduce((best, row) => (row.f1 > best.f1 ? row : best), costed[0]);
  const catch90 = [...costed].reverse().find((row) => row.recall >= 0.9) || costed[0];
  const at50 = costed.find((row) => Math.abs(row.t - 0.5) < 1e-6) || costed[Math.round(0.5 * 100) - 1];
  const savings = at50.cost - cur.cost;
  const breakEven = fnCost + fpCost > 0 ? fpCost / (fnCost + fpCost) : 0.5;
  const ratio = fpCost > 0 ? fnCost / fpCost : Infinity;

  const recall = cur.tp + cur.fn > 0 ? cur.tp / (cur.tp + cur.fn) : 0;
  const precision = cur.tp + cur.fp > 0 ? cur.tp / (cur.tp + cur.fp) : 0;
  const f1 = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0;
  const flaggedShare = cur.flagged / evalData.holdout.rows;

  const costPerCustomer = cur.cost / evalData.holdout.rows;
  const cost50PerCustomer = at50.cost / evalData.holdout.rows;

  const rocData = evalData.roc.fpr.map((x, i) => ({
    x,
    y: evalData.roc.tpr[i],
    diag: x,
  }));
  const prData = evalData.pr.recall.map((x, i) => ({
    x,
    y: evalData.pr.precision[i],
    baseline: evalData.pr.baseline,
  }));
  const calData = evalData.calibration.map((c) => ({ ...c, identity: c.meanPred }));

  const setT = (value, label) => {
    const t = clamp(Math.round(value * 100) / 100, 0.05, 0.95);
    setThreshold(sig, t);
    if (label) toast(`${label} → threshold ${t.toFixed(2)}`, 'teal');
  };

  const presets = [
    { id: 'default', label: '0.50 default', value: 0.5, hint: 'The arbitrary cut-off most libraries use.' },
    { id: 'f1', label: 'Max F1', value: maxF1Row.t, hint: `Best balance of precision and recall → ${maxF1Row.t.toFixed(2)}` },
    {
      id: 'cost',
      label: 'Min expected cost',
      value: optimal.t,
      hint: `Cheapest total bill with your costs → ${optimal.t.toFixed(2)} (${money(optimal.cost)})`,
    },
    {
      id: 'recall',
      label: 'Catch 90% of churners',
      value: catch90.t,
      hint: `Highest threshold still reaching 90% recall → ${catch90.t.toFixed(2)} (${pct(catch90.recall)})`,
    },
  ];

  const closestPreset = presets.reduce((best, p) =>
    Math.abs(p.value - threshold) < Math.abs(best.value - threshold) ? p : best,
  );

  const costChartData = costed.map((row) => ({
    t: row.t,
    cost: row.cost,
    fn: row.fn,
    fp: row.fp,
    flagged: row.flagged,
    recall: row.recall,
    precision: row.precision,
  }));

  const prfData = costed.map((row) => ({
    t: row.t,
    Precision: row.precision,
    Recall: row.recall,
    F1: row.f1,
  }));

  const checkpointQ = `A missed churner costs ${moneyFull(fnCost)} in lost future value; a wasted retention offer costs ${moneyFull(
    fpCost,
  )}. At a 0.50 threshold your model misses more churners than it raises false alarms. Which way should the threshold move — and why?`;
  const checkpointExplanation = `Flag a customer when the expected cost of missing them exceeds the expected cost of a wasted offer: flag if p × ${moneyFull(
    fnCost,
  )} > (1 − p) × ${moneyFull(fpCost)}, i.e. p > ${pct(breakEven, 1)}. With a ${ratio >= 100 ? Math.round(ratio) : fixed(ratio, 1)}× asymmetry, that break-even sits far below 0.50, so the threshold moves down. Lowering it trades cheap false alarms for expensive missed churners — exactly the trade the cost curve prices for you.`;

  return (
    <div className="stage">
      {headers}

      <Callout tone="blue" title="The two levers on this page">
        <b>The threshold</b> decides who gets an offer. <b>The cost inputs</b> decide what each mistake is worth. Neither
        is a property of the model — they are business decisions. Change either and watch the confusion matrix, the
        expected bill and the optimal cut-off move. The model itself does not change at all.
      </Callout>

      <Card className="pad inspect-strip">
        <div className="inspect-strip-main">
          <div>
            <div className="card-kicker">
              <SlidersHorizontal size={14} /> Model being scored
            </div>
            <div className="inspect-strip-sub">
              {modelMeta.name} · {evalData.holdout.label} · {int(evalData.holdout.rows)} rows · ROC-AUC{' '}
              <b className="mono">{fixed(m.roc_auc, 4)}</b>
            </div>
          </div>
          <div className="pills">
            {models.map((mo) => (
              <button
                key={mo.id}
                type="button"
                className={cx('pill', selected === mo.id && 'active')}
                onClick={() => {
                  if (selected === mo.id) return;
                  setInspectModel(sig, mo.id);
                }}
              >
                {mo.short}
              </button>
            ))}
          </div>
        </div>
        {saturated ? (
          <div className="inspect-strip-sat">
            <TriangleAlert size={15} />
            <div>
              <b>{modelMeta.name} is saturated on this cohort:</b> only {pct(sat.shareUncertain, 2)} of holdout rows
              score between 0.05 and 0.95, so almost every threshold flags the same handful of uncertain rows. The
              cost maths still works, but the curve is flat and boring — switch to <b>LogReg</b> above to see a
              threshold trade-off with real shape.
            </div>
          </div>
        ) : null}
      </Card>

      <div className="grid threshold-grid gap-md">
        <Card className="pad cost-inputs">
          <div className="card-kicker">
            <CircleDollarSign size={14} /> What does each mistake cost?
          </div>
          <div className="cost-input-grid">
            <label className="cost-field">
              <span className="cost-field-label">
                <span className="cost-dot fn" /> False negative · missed churner
              </span>
              <div className="cost-input-wrap">
                <span className="cost-currency">$</span>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={state.costs.fn}
                  onChange={(e) => setCosts({ fn: Math.max(0, Number(e.target.value) || 0) })}
                />
              </div>
              <span className="cost-field-hint">Lost future value of a customer who leaves.</span>
            </label>
            <label className="cost-field">
              <span className="cost-field-label">
                <span className="cost-dot fp" /> False positive · wasted offer
              </span>
              <div className="cost-input-wrap">
                <span className="cost-currency">$</span>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={state.costs.fp}
                  onChange={(e) => setCosts({ fp: Math.max(0, Number(e.target.value) || 0) })}
                />
              </div>
              <span className="cost-field-hint">Discount or perk given to someone who would have stayed.</span>
            </label>
          </div>
          <div className="cost-preset-row">
            <span className="cost-preset-label">Scenarios</span>
            <div className="pills">
              {[
                { label: '10× asymmetry · $500 / $50', fn: 500, fp: 50 },
                { label: '5× · $250 / $50', fn: 250, fp: 50 },
                { label: 'Symmetric · $100 / $100', fn: 100, fp: 100 },
                { label: 'Cheap miss · $100 / $100', fn: 100, fp: 100 },
              ]
                .filter((p, i, arr) => arr.findIndex((x) => x.fn === p.fn && x.fp === p.fp) === i)
                .filter((p) => !(p.fn === 100 && p.label.startsWith('Cheap')))
                .map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={cx('pill', state.costs.fn === p.fn && state.costs.fp === p.fp && 'active')}
                    onClick={() => setCosts({ fn: p.fn, fp: p.fp })}
                  >
                    {p.label}
                  </button>
                ))}
            </div>
          </div>
          <div className="breakeven-box">
            <HoverPreview
              preview={
                <div className="cp-card">
                  <div className="cp-title">Where did {pct(breakEven, 1)} come from?</div>
                  <p className="cp-text">
                    If a customer has churn probability p and you flag them, you expect to waste an offer on a stayer:
                    (1 − p) × {moneyFull(fpCost)}. If you skip them, you expect to lose a churner: p ×{' '}
                    {moneyFull(fnCost)}. Flagging is cheaper as soon as the second number is larger:
                    p &gt; fp ÷ (fn + fp).
                  </p>
                </div>
              }
            >
              <span className="breakeven-chip">
                <Scale size={13} /> Break-even risk <b className="mono">{pct(breakEven, 1)}</b>
                <Info size={12} />
              </span>
            </HoverPreview>
            <span className="breakeven-note">
              If probabilities were perfectly calibrated, you would flag anyone above {pct(breakEven, 1)}. Because
              models are rarely perfectly calibrated, use the expected-cost curve below to pick the actual cut-off —
              hover the chip for the algebra.
            </span>
          </div>
        </Card>

        <Card className="pad threshold-dial">
          <div className="dial-head">
            <div>
              <div className="card-kicker">
                <Gauge size={14} /> Decision threshold
              </div>
              <div className="dial-value mono">{threshold.toFixed(2)}</div>
            </div>
            <Badge tone={saturated ? 'slate' : threshold < breakEven + 0.02 ? 'amber' : 'teal'}>
              {threshold < 0.5 ? 'more aggressive' : threshold > 0.5 ? 'more cautious' : 'default cut-off'}
            </Badge>
          </div>
          <input
            className="threshold-slider"
            type="range"
            min="0.05"
            max="0.95"
            step="0.01"
            value={threshold}
            aria-label="Decision threshold"
            onChange={(e) => setThreshold(sig, Number(e.target.value))}
          />
          <div className="slider-scale mono">
            <span>0.05 · flag almost everyone</span>
            <span>0.50</span>
            <span>0.95 · flag only near-certain</span>
          </div>
          <div className="dial-presets">
            {presets.map((p) => (
              <HoverPreview
                key={p.id}
                preview={
                  <div className="cp-card">
                    <div className="cp-title">{p.label}</div>
                    <div className="cp-row">
                      <span>Threshold</span>
                      <b className="mono">{p.value.toFixed(2)}</b>
                    </div>
                    <p className="cp-text">{p.hint}</p>
                  </div>
                }
              >
                <button
                  type="button"
                  className={cx('preset-btn', Math.abs(p.value - threshold) < 0.006 && 'active')}
                  onClick={() => setT(p.value, p.label)}
                >
                  <span>{p.label}</span>
                  <b className="mono">{p.value.toFixed(2)}</b>
                </button>
              </HoverPreview>
            ))}
          </div>
          <div className="dial-foot">
            <span>
              Closest preset: <b>{closestPreset.label}</b>
            </span>
            <span className="mono">
              {int(cur.flagged)} of {int(evalData.holdout.rows)} flagged ({pct(flaggedShare)})
            </span>
          </div>
        </Card>
      </div>

      <div className="grid cols-4 gap-md">
        <Stat
          label="Expected cost at this threshold"
          value={money(cur.cost)}
          sub={`${moneyFull(cur.cost)} over ${int(evalData.holdout.rows)} holdout rows`}
          tone="rose"
          icon={DollarSign}
          count={cur.cost}
          countFormat={(v) => money(v)}
        />
        <Stat
          label="Churners caught (recall)"
          value={pct(recall)}
          sub={`${int(cur.tp)} of ${int(cur.tp + cur.fn)} real churners flagged`}
          tone="teal"
          icon={Target}
        />
        <Stat
          label="Precision of alarms"
          value={pct(precision)}
          sub={`${int(cur.fp)} wasted offers for ${int(cur.tp)} true saves`}
          tone="blue"
          icon={ShieldCheck}
        />
        <Stat
          label="Savings vs 0.50"
          value={
            savings > 0 ? (
              <span className="txt-teal">+{money(savings)}</span>
            ) : savings < 0 ? (
              <span className="txt-amber">−{money(Math.abs(savings))}</span>
            ) : (
              '$0'
            )
          }
          sub={
            savings >= 0
              ? `Your cut-off beats the 0.50 default by ${money(Math.abs(savings))} on this holdout`
              : `You are paying ${money(Math.abs(savings))} more than the 0.50 default`
          }
          tone="amber"
          icon={savings >= 0 ? ArrowDownRight : ArrowUpRight}
        />
      </div>

      <div className="grid threshold-main gap-md">
        <Card className="pad">
          <div className="matrix-head">
            <div>
              <div className="card-kicker">
                <Scale size={14} /> Confusion matrix at threshold {threshold.toFixed(2)}
              </div>
              <div className="matrix-sub">
                Every holdout customer falls in exactly one cell. Hover a cell for the share of all customers it
                represents.
              </div>
            </div>
          </div>
          <div className="matrix-grid">
            <div className="matrix-axis matrix-axis-col">Predicted churn</div>
            <div className="matrix-axis matrix-axis-row">Actual outcome</div>
            <HoverPreview
              block
              className="matrix-cell-wrap"
              preview={
                <div className="cp-card">
                  <div className="cp-title">True positive · caught churner</div>
                  <div className="cp-row">
                    <span>Customers</span>
                    <b className="mono">{int(cur.tp)}</b>
                  </div>
                  <div className="cp-row">
                    <span>Share of holdout</span>
                    <b className="mono">{pct(cur.tp / evalData.holdout.rows, 1)}</b>
                  </div>
                  <p className="cp-text">
                    Churned and flagged. An offer was sent to someone who needed it — value saved:{' '}
                    {moneyFull(cur.tp * fnCost)} at your cost assumptions (before offer cost).
                  </p>
                </div>
              }
            >
              <div className="matrix-cell tone-teal">
                <span className="matrix-tag">True positive</span>
                <span className="matrix-count mono">{int(cur.tp)}</span>
                <span className="matrix-note">churners we flagged &amp; can try to save</span>
                <div className="matrix-mini">
                  <span style={{ width: `${(cur.tp / evalData.holdout.rows) * 100}%` }} />
                </div>
              </div>
            </HoverPreview>
            <HoverPreview
              block
              className="matrix-cell-wrap"
              preview={
                <div className="cp-card">
                  <div className="cp-title">False positive · wasted offer</div>
                  <div className="cp-row">
                    <span>Customers</span>
                    <b className="mono">{int(cur.fp)}</b>
                  </div>
                  <div className="cp-row">
                    <span>Cost at {moneyFull(fpCost)} each</span>
                    <b className="mono">{moneyFull(cur.fp * fpCost)}</b>
                  </div>
                  <p className="cp-text">
                    Stayed, but flagged. A retention discount went to someone who did not need it — annoying and
                    expensive at volume, but cheaper than losing a customer.
                  </p>
                </div>
              }
            >
              <div className="matrix-cell tone-blue">
                <span className="matrix-tag">False positive</span>
                <span className="matrix-count mono">{int(cur.fp)}</span>
                <span className="matrix-note">loyal customers who got a needless offer</span>
                <div className="matrix-mini">
                  <span style={{ width: `${(cur.fp / evalData.holdout.rows) * 100}%` }} />
                </div>
              </div>
            </HoverPreview>
            <HoverPreview
              block
              className="matrix-cell-wrap"
              preview={
                <div className="cp-card">
                  <div className="cp-title">False negative · missed churner</div>
                  <div className="cp-row">
                    <span>Customers</span>
                    <b className="mono">{int(cur.fn)}</b>
                  </div>
                  <div className="cp-row">
                    <span>Cost at {moneyFull(fnCost)} each</span>
                    <b className="mono">{moneyFull(cur.fn * fnCost)}</b>
                  </div>
                  <p className="cp-text">
                    Churned, but scored below the threshold. No offer was sent. This is the expensive cell whenever
                    customer lifetime value dwarfs a discount.
                  </p>
                </div>
              }
            >
              <div className="matrix-cell tone-amber">
                <span className="matrix-tag">False negative</span>
                <span className="matrix-count mono">{int(cur.fn)}</span>
                <span className="matrix-note">churners we missed — no offer sent</span>
                <div className="matrix-mini">
                  <span style={{ width: `${(cur.fn / evalData.holdout.rows) * 100}%` }} />
                </div>
              </div>
            </HoverPreview>
            <HoverPreview
              block
              className="matrix-cell-wrap"
              preview={
                <div className="cp-card">
                  <div className="cp-title">True negative · correctly left alone</div>
                  <div className="cp-row">
                    <span>Customers</span>
                    <b className="mono">{int(cur.tn)}</b>
                  </div>
                  <div className="cp-row">
                    <span>Share of holdout</span>
                    <b className="mono">{pct(cur.tn / evalData.holdout.rows, 1)}</b>
                  </div>
                  <p className="cp-text">Stayed and not flagged. No cost, no intervention needed.</p>
                </div>
              }
            >
              <div className="matrix-cell tone-slate">
                <span className="matrix-tag">True negative</span>
                <span className="matrix-count mono">{int(cur.tn)}</span>
                <span className="matrix-note">stayers correctly left alone</span>
                <div className="matrix-mini">
                  <span style={{ width: `${(cur.tn / evalData.holdout.rows) * 100}%` }} />
                </div>
              </div>
            </HoverPreview>
          </div>
          <div className="matrix-costline">
            <span>
              <b>Cost =</b> {int(cur.fn)} × {moneyFull(fnCost)} + {int(cur.fp)} × {moneyFull(fpCost)}
            </span>
            <span className="mono strong">
              = {moneyFull(cur.fn * fnCost)} + {moneyFull(cur.fp * fpCost)} = {moneyFull(cur.cost)}
            </span>
          </div>
          <p className="table-note">
            Per customer, this threshold costs <b>{money(costPerCustomer)}</b> versus <b>{money(cost50PerCustomer)}</b>{' '}
            at the 0.50 default on this holdout. {savings > 0 ? `That is ${money(savings)} saved across ${int(evalData.holdout.rows)} customers.` : savings < 0 ? `That is ${money(Math.abs(savings))} more spent than the default.` : 'Same bill as the default.'}
          </p>
        </Card>

        <Card className="pad">
          <div className="card-kicker">
            <Info size={14} /> How to choose, step by step
          </div>
          <ol className="how-list">
            <li>
              <b>Write down the costs.</b> A missed churner forfeits their future value; a false alarm costs a discount.
              Get both numbers from the business, not from the dataset.
            </li>
            <li>
              <b>Sweep the threshold.</b> For every cut-off, count the errors and multiply by their costs. The curve on
              the right is computed live on the untouched holdout.
            </li>
            <li>
              <b>Pick the minimum.</b> With your inputs it sits at <b className="mono">{optimal.t.toFixed(2)}</b> —{' '}
              {optimal.t < 0.05
                ? 'at or below the slider floor, meaning the cost-minimising choice is to flag almost everyone. Check whether the model’s probabilities are calibrated; if not, the sweep is the honest guide.'
                : `expected cost ${money(optimal.cost)} over the holdout, ${money(Math.abs(optimal.cost - at50.cost))} ${optimal.cost < at50.cost ? 'cheaper' : 'more expensive'} than the 0.50 default.`}
            </li>
            <li>
              <b>Check the operating point.</b> Do not blindly trust the mathematical minimum: look at how many offers
              the retention team can actually deliver, and at recall, precision and calibration at that cut-off.
            </li>
            <li>
              <b>Re-tune when costs change.</b> A discount campaign that gets cheaper, or a price rise that makes
              churn pricier, moves the optimal threshold.
            </li>
          </ol>
          <div className="opt-compare">
            {[
              { label: '0.50 default', row: at50, kind: 'slate' },
              { label: 'Max F1', row: maxF1Row, kind: 'violet' },
              { label: 'Catch 90% recall', row: catch90, kind: 'blue' },
              { label: 'Min expected cost', row: optimal, kind: 'teal' },
            ].map((o) => (
              <button
                type="button"
                key={o.label}
                className={cx('opt-row', `tone-${o.kind}`, Math.abs(o.row.t - threshold) < 0.006 && 'active')}
                onClick={() => setT(o.row.t)}
              >
                <span className="opt-name">{o.label}</span>
                <span className="opt-t mono">t = {o.row.t.toFixed(2)}</span>
                <span className="opt-metrics mono">
                  recall {pct(o.row.recall, 0)} · prec {pct(o.row.precision, 0)}
                </span>
                <span className="opt-cost mono">{money(o.row.cost)}</span>
              </button>
            ))}
          </div>
          <p className="table-note">
            Click any row to jump the slider there. Notice how <b>Max F1</b> and <b>Min cost</b> disagree once the cost
            of a missed churner is much larger than a wasted offer — F1 treats both errors as equally important, which
            is a modelling convention, not a business fact.
          </p>
        </Card>
      </div>

      <SectionTitle
        sub="Hover the cost curve to see the error bill at any threshold. The rose line is the total expected cost; the dashed vertical lines mark the 0.50 default, your current cut-off, and the minimum-cost threshold."
      >
        The expected-cost curve
      </SectionTitle>
      <Card className="pad">
        <ChartFrame
          title={`Expected cost per threshold · missed churner ${moneyFull(fnCost)} · wasted offer ${moneyFull(fpCost)}`}
          sub={`Computed on ${int(evalData.holdout.rows)} untouched holdout rows. Cost = ${moneyFull(fnCost)} × false negatives + ${moneyFull(fpCost)} × false positives.`}
          height={320}
          right={
            <div className="chart-right-badges">
              <Badge tone="teal" dot>
                Min cost at {optimal.t.toFixed(2)} · {money(optimal.cost)}
              </Badge>
              <Badge tone="slate">Default 0.50 · {money(at50.cost)}</Badge>
            </div>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={costChartData} margin={{ top: 14, right: 22, left: 6, bottom: 18 }}>
              <CartesianGrid {...GRID} />
              <XAxis
                dataKey="t"
                {...AXIS}
                ticks={SWEEP_TICKS}
                tickFormatter={(v) => Number(v).toFixed(1)}
                label={{ value: 'decision threshold', position: 'insideBottom', offset: -10, fill: COLORS.axis, fontSize: 11 }}
              />
              <YAxis {...AXIS} width={62} tickFormatter={(v) => money(v)} />
              <Tooltip content={<CostTip fnCost={fnCost} fpCost={fpCost} />} cursor={{ stroke: 'rgba(0,59,27,0.2)', strokeDasharray: '4 4' }} />
              <ReferenceLine x={0.5} stroke={COLORS.slate} strokeDasharray="5 4" strokeWidth={1.4} />
              <ReferenceLine
                x={optimal.t}
                stroke={COLORS.teal}
                strokeDasharray="3 3"
                strokeWidth={1.6}
                label={{ value: 'min cost', position: 'insideTopRight', fill: COLORS.teal, fontSize: 10.5 }}
              />
              <ReferenceLine
                x={threshold}
                stroke={COLORS.amber}
                strokeWidth={2}
                label={{ value: `you · ${threshold.toFixed(2)}`, position: 'insideTopLeft', fill: COLORS.amber, fontSize: 10.5 }}
              />
              <Line
                type="monotone"
                dataKey="cost"
                name="Expected cost"
                stroke={COLORS.rose}
                strokeWidth={2.8}
                dot={false}
                activeDot={{ r: 5.5, fill: COLORS.rose, stroke: '#FFFFFF', strokeWidth: 2 }}
                animationDuration={350}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartFrame>
        <p className="table-note">
          The U-shape is the whole lesson: set the threshold too low and you drown the retention team in wasted offers;
          too high and churners walk out unnoticed. The bottom of the curve shifts right or left as you change the two
          cost inputs or the model. The slider’s minimum is 0.05, so when the true minimum would sit lower the curve
          simply keeps falling toward the left edge — a sign you are in a regime where almost everyone should be
          flagged (and a prompt to check <Term id="calibration">calibration</Term>).
        </p>
      </Card>

      <div className="grid cols-2 gap-md">
        <ChartFrame
          title="Precision, recall and F1 vs threshold"
          sub="As the cut-off rises, precision climbs (fewer false alarms) while recall falls (more missed churners). F1 peaks somewhere in between — but it ignores your costs."
          height={290}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={prfData} margin={{ top: 12, right: 18, left: 0, bottom: 6 }}>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="t" {...AXIS} ticks={SWEEP_TICKS} tickFormatter={(v) => Number(v).toFixed(1)} />
              <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} {...AXIS} width={46} />
              <Tooltip content={<PrfTip />} cursor={{ stroke: 'rgba(0,59,27,0.2)', strokeDasharray: '4 4' }} />
              <ReferenceLine x={threshold} stroke={COLORS.amber} strokeWidth={1.8} />
              <Line type="monotone" dataKey="Precision" stroke={COLORS.blue} strokeWidth={2.2} dot={false} />
              <Line type="monotone" dataKey="Recall" stroke={COLORS.teal} strokeWidth={2.2} dot={false} />
              <Line type="monotone" dataKey="F1" stroke={COLORS.violet} strokeWidth={2.6} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </ChartFrame>

        <div className="stack">
          <ChartFrame
            title={`ROC curve · AUC ${fixed(evalData.roc.auc, 4)}`}
            sub="Ranking quality across every possible threshold at once. Hover any point."
            height={220}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rocData} margin={{ top: 8, right: 18, left: 0, bottom: 4 }}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="x" type="number" domain={[0, 1]} {...AXIS} tickFormatter={(v) => Number(v).toFixed(1)} />
                <YAxis domain={[0, 1]} {...AXIS} width={42} tickFormatter={(v) => Number(v).toFixed(1)} />
                <Tooltip content={<CurveTip xName="False positive rate" yName="True positive rate" />} />
                <Line type="monotone" dataKey="y" name="TPR" stroke={COLORS.teal} strokeWidth={2.6} dot={false} activeDot={{ r: 4.5 }} />
                <Line type="linear" dataKey="diag" name="Random" stroke={COLORS.slate} strokeWidth={1.3} strokeDasharray="4 4" dot={false} activeDot={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartFrame>
          <ChartFrame
            title={`Precision–recall curve · average precision ${fixed(evalData.pr.ap, 4)}`}
            sub={`Baseline = share of holdout who churned (${pct(evalData.pr.baseline)}). More informative than ROC when churn is rare.`}
            height={220}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={prData} margin={{ top: 8, right: 18, left: 0, bottom: 4 }}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="x" type="number" domain={[0, 1]} {...AXIS} tickFormatter={(v) => Number(v).toFixed(1)} />
                <YAxis domain={[0, 1]} {...AXIS} width={42} tickFormatter={(v) => Number(v).toFixed(1)} />
                <Tooltip content={<CurveTip xName="Recall" yName="Precision" />} />
                <ReferenceLine y={evalData.pr.baseline} stroke={COLORS.slate} strokeDasharray="4 4" strokeWidth={1.3} />
                <Line type="monotone" dataKey="y" name="Precision" stroke={COLORS.amber} strokeWidth={2.6} dot={false} activeDot={{ r: 4.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </ChartFrame>
        </div>
      </div>

      <SectionTitle
        sub="Predicted risk vs what actually happened, in ten equal-sized buckets ordered from least to most risky. A well-calibrated model tracks the diagonal."
      >
        Calibration — can you trust the probability itself?
      </SectionTitle>
      <Card className="pad">
        <div className="cal-grid">
          <ChartFrame
            title={`Calibration deciles · ${evalData.holdout.label}`}
            sub="Hover a point to see the bucket size and the risk range it covers. Below the diagonal = the model is over-confident; above = under-confident."
            height={300}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={calData} margin={{ top: 12, right: 22, left: 4, bottom: 8 }}>
                <CartesianGrid {...GRID} />
                <XAxis
                  dataKey="meanPred"
                  type="number"
                  domain={[0, 1]}
                  ticks={[0, 0.25, 0.5, 0.75, 1]}
                  tickFormatter={(v) => `${Math.round(v * 100)}%`}
                  {...AXIS}
                  label={{ value: 'mean predicted risk', position: 'insideBottom', offset: -6, fill: COLORS.axis, fontSize: 11 }}
                />
                <YAxis
                  domain={[0, 1]}
                  ticks={[0, 0.25, 0.5, 0.75, 1]}
                  tickFormatter={(v) => `${Math.round(v * 100)}%`}
                  {...AXIS}
                  width={46}
                />
                <Tooltip content={<CalibrationTip />} />
                <Line type="linear" dataKey="identity" name="Perfect calibration" stroke={COLORS.slate} strokeWidth={1.4} strokeDasharray="4 4" dot={false} activeDot={false} />
                <Line
                  type="monotone"
                  dataKey="actualRate"
                  name="Actual churn rate"
                  stroke={COLORS.teal}
                  strokeWidth={2.6}
                  dot={{ r: 4.2, fill: COLORS.teal, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </ChartFrame>
          <div className="cal-side">
            <div className="cal-block">
              <div className="card-kicker">
                <Sparkles size={14} /> Reading the deciles
              </div>
              <p className="body-text">
                Each point is one tenth of the holdout ({int(Math.round(evalData.holdout.rows / 10))} customers),
                bucketed by predicted risk. If the teal point for the top decile sits at predicted{' '}
                {pct(calData[calData.length - 1]?.meanPred ?? 0, 0)} and actual{' '}
                {pct(calData[calData.length - 1]?.actualRate ?? 0, 0)}, that tells you whether “80% risk” really means
                80 in 100 customers churn.
              </p>
            </div>
            <div className="cal-block">
              <div className="cal-kicker-list">
                {evalData.calibration.map((c) => {
                  const gap = c.actualRate - c.meanPred;
                  return (
                    <div className="cal-row" key={c.decile}>
                      <span className="cal-dec mono">D{c.decile}</span>
                      <span className="cal-pred mono">{pct(c.meanPred, 0)}</span>
                      <span className="cal-arrow">→</span>
                      <span className={cx('cal-actual mono', Math.abs(gap) > 0.1 ? 'off' : 'on')}>
                        {pct(c.actualRate, 0)}
                      </span>
                      <span className={cx('cal-gap mono', gap > 0 ? 'up' : 'down')}>
                        {gap >= 0 ? '+' : '−'}
                        {Math.abs(gap * 100).toFixed(0)} pp
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="cal-block muted-block">
              <div className="card-kicker">
                <TriangleAlert size={14} /> Why calibration matters here
              </div>
              <p className="body-text">
                Break-even maths compares probabilities with costs. If a model says 0.60 but the real rate is 0.25, the
                break-even rule misfires. Good ranking (ROC-AUC) and honest probabilities (calibration) are different
                qualities — check both before using the formula, and trust the empirical cost curve over the formula
                when they disagree. If needed, recalibrate with isotonic regression or Platt scaling on a validation
                set.
              </p>
            </div>
          </div>
        </div>
      </Card>

      <Checkpoint
        id="threshold"
        question={checkpointQ}
        options={[
          'Up — a lower recall always means fewer mistakes.',
          `Down — a missed churner is worth far more than a wasted offer, so the break-even risk (${pct(
            breakEven,
            1,
          )}) sits well below 0.50 and more customers should be flagged.`,
          'Keep it at 0.50 — thresholds are a model hyperparameter that should never depend on money.',
          'Down only if it makes accuracy go up.',
        ]}
        correct={1}
        explanation={checkpointExplanation}
        wrongHint="Write the expected cost of flagging vs not flagging: p × cost(miss) versus (1 − p) × cost(wasted offer)."
      />

      <PageNav current="threshold" />
    </div>
  );
}
