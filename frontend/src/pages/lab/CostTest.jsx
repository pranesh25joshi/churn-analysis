import { useEffect, useMemo, useState } from 'react';
import {
  CircleDollarSign,
  Gauge,
  Info,
  Scale,
  Target,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { api } from '../../api.js';
import { useLab } from '../../state.jsx';
import { toast } from '../../components/interactive.jsx';
import { PinNote } from '../../components/chrome.jsx';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  COLORS,
  AXIS,
  GRID,
} from '../../components/charts.jsx';
import { clamp, cx, int, pct } from '../../lib/format.js';

const RATIOS = ['spend_per_month', 'support_calls_per_month', 'delay_per_usage'];
const COST_CFG = { strategy: 'clean_cohort', features: RATIOS, binNumeric: false };
const COST_SIG = 'pin:cost:clean_cohort:ratios:nobins';
const SWEEP_TICKS = [0.1, 0.3, 0.5, 0.7, 0.9];

const SCENARIOS = [
  { fn: 500, fp: 50 },
  { fn: 250, fp: 50 },
  { fn: 100, fp: 100 },
];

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

function CostTip({ active, payload, fnCost, fpCost }) {
  if (!active || !payload?.length) return null;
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

export default function CostTest() {
  const { meta, state, setCosts, setThreshold, setInspectModel } = useLab();
  const models = meta.arenaModels;
  const rawSelected = state.inspectModels?.[COST_SIG] || 'logreg';
  const selected = models.some((m) => m.id === rawSelected) ? rawSelected : 'logreg';
  const modelMeta = models.find((m) => m.id === selected) || models[0];

  const fnCost = Math.max(0, Number(state.costs?.fn) || 0);
  const fpCost = Math.max(0, Number(state.costs?.fp) || 0);
  const rawT = state.thresholds?.[COST_SIG];
  const threshold = clamp(Math.round((rawT ?? 0.5) * 100) / 100, 0.01, 0.99);

  const [evalData, setEvalData] = useState(null);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .evaluate(COST_CFG, selected)
      .then((res) => {
        if (!cancelled) setEvalData({ ...res, _sel: selected });
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, nonce]);

  const fresh = !!evalData && evalData._sel === selected && !error;

  const derived = useMemo(() => {
    if (!fresh) return null;
    const sweep = evalData.thresholdSweep || [];
    if (!sweep.length) return null;
    const m = evalData.metricsAt05;
    const sat = evalData.isSaturated;
    const saturated = !!sat && sat.shareUncertain < sat.threshold && m.roc_auc >= 0.995;
    const costed = sweep.map((row) => ({
      ...row,
      cost: row.fn * fnCost + row.fp * fpCost,
    }));
    const idx = clamp(Math.round(threshold * 100) - 1, 0, costed.length - 1);
    const cur = costed[idx];
    const optimal = costed.reduce((best, row) => (row.cost < best.cost ? row : best), costed[0]);
    const maxF1 = costed.reduce((best, row) => (row.f1 > best.f1 ? row : best), costed[0]);
    const catch90 = [...costed].reverse().find((row) => row.recall >= 0.9) || costed[0];
    const at50 = costed.find((row) => Math.abs(row.t - 0.5) < 1e-6) || costed[Math.min(costed.length - 1, 49)];
    const breakEven = fnCost + fpCost > 0 ? fpCost / (fnCost + fpCost) : 0.5;
    const savings = at50.cost - cur.cost;
    return {
      m,
      sat,
      saturated,
      costed,
      cur,
      optimal,
      maxF1,
      catch90,
      at50,
      breakEven,
      savings,
      rows: evalData.holdout?.rows || 0,
      flaggedShare: evalData.holdout?.rows ? cur.flagged / evalData.holdout.rows : 0,
    };
  }, [fresh, evalData, fnCost, fpCost, threshold]);

  const setT = (value, label) => {
    const t = clamp(Math.round(value * 100) / 100, 0.01, 0.99);
    setThreshold(COST_SIG, t);
    if (label) toast(`${label} → threshold ${t.toFixed(2)}`, 'teal');
  };

  return (
    <section id="lab-cost" className="lab-test glass-node" aria-labelledby="lab-cost-title">
      <header className="lab-test-head">
        <div className="lab-test-kicker mono">
          <span>Test 02</span>
          <span className="lab-test-dot" aria-hidden="true" />
          <span>Threshold &amp; cost</span>
        </div>
        <div className="lab-test-head-row">
          <div>
            <h3 id="lab-cost-title" className="lab-test-title">
              Price the two mistakes, then pick the cut-off.
            </h3>
            <p className="lab-test-lede">
              A missed churner and a wasted offer rarely cost the same. The model is pinned to the clean cohort with
              the three ratios and no bins so its probabilities keep useful shape; the stored curve is re-priced
              instantly as you move the cost inputs and threshold slider.
            </p>
          </div>
          <a className="lab-text-link" href="/article#ch-threshold">
            Why the cut-off is a business call →
          </a>
        </div>
      </header>

      <div className="lab-pin-bar">
        <PinNote>
          Pinned: clean cohort · {RATIOS.length} ratios · no bins
        </PinNote>
        <div className="lab-pills" role="group" aria-label="Model scored on this holdout">
          {models.map((mo) => (
            <button
              key={mo.id}
              type="button"
              className={cx('lab-pill', selected === mo.id && 'is-active')}
              aria-pressed={selected === mo.id}
              title={`${mo.name} · ${mo.family}`}
              onClick={() => {
                if (selected !== mo.id) setInspectModel(COST_SIG, mo.id);
              }}
            >
              {mo.short}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="lab-warn is-error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            <b>Could not score the holdout with {modelMeta.name}.</b> {error}
            <button type="button" className="lab-btn small" onClick={() => setNonce((n) => n + 1)}>
              Retry
            </button>
          </div>
        </div>
      ) : !derived ? (
        <div className="lab-loading" role="status" aria-live="polite">
          <span className="lab-spinner big" aria-hidden="true" />
          <div>
            <b>Scoring the holdout with {modelMeta.name} and sweeping the threshold…</b>
            <span>One evaluation call builds the cost curve, confusion counts and calibration in one pass.</span>
          </div>
        </div>
      ) : (
        <>
          {derived.saturated ? (
            <div className="lab-warn" role="status">
              <TriangleAlert size={16} aria-hidden="true" />
              <div>
                <b>{modelMeta.name} is saturated on this cohort.</b> Only {pct(derived.sat.shareUncertain, 2)} of
                holdout rows score between 0.05 and 0.95, so almost every threshold flags the same rows. The cost
                maths still works, but the curve is nearly flat — switch to <b>LogReg</b> for a trade-off with real
                shape.
              </div>
            </div>
          ) : null}

          <div className="lab-cost-top">
            <div className="lab-card lab-cost-inputs">
              <div className="lab-card-kicker">
                <CircleDollarSign size={14} aria-hidden="true" /> What does each mistake cost?
              </div>
              <div className="lab-cost-fields">
                <label className="lab-cost-field">
                  <span className="lab-cost-field-label">
                    <i className="lab-dot is-amber" aria-hidden="true" /> Missed churner · false negative
                  </span>
                  <span className="lab-cost-input">
                    <span>$</span>
                    <input
                      type="number"
                      min="0"
                      step="10"
                      inputMode="numeric"
                      value={state.costs?.fn ?? 0}
                      onChange={(e) => setCosts({ fn: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </span>
                  <small>Lost future value when a churner walks out unflagged.</small>
                </label>
                <label className="lab-cost-field">
                  <span className="lab-cost-field-label">
                    <i className="lab-dot is-blue" aria-hidden="true" /> Wasted offer · false positive
                  </span>
                  <span className="lab-cost-input">
                    <span>$</span>
                    <input
                      type="number"
                      min="0"
                      step="10"
                      inputMode="numeric"
                      value={state.costs?.fp ?? 0}
                      onChange={(e) => setCosts({ fp: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </span>
                  <small>Discount or perk given to someone who would have stayed.</small>
                </label>
              </div>
              <div className="lab-scenarios">
                <span className="lab-mini-label mono">Scenarios</span>
                <div className="lab-pills">
                  {SCENARIOS.map((p) => (
                    <button
                      key={`${p.fn}-${p.fp}`}
                      type="button"
                      className={cx('lab-pill', fnCost === p.fn && fpCost === p.fp && 'is-active')}
                      aria-pressed={fnCost === p.fn && fpCost === p.fp}
                      onClick={() => setCosts({ fn: p.fn, fp: p.fp })}
                    >
                      {p.fn === p.fp ? 'Symmetric' : `${Math.round(p.fn / p.fp)}×`} · ${p.fn} / ${p.fp}
                    </button>
                  ))}
                </div>
              </div>
              <div className="lab-breakeven">
                <span className="lab-breakeven-chip" title="Flag when p × cost(miss) > (1 − p) × cost(offer), i.e. p > offer ÷ (miss + offer)">
                  <Scale size={13} aria-hidden="true" /> Break-even risk{' '}
                  <b className="mono">{pct(derived.breakEven, 1)}</b>
                  <Info size={12} aria-hidden="true" />
                </span>
                <span className="lab-breakeven-note">
                  If scores were perfectly calibrated, flagging is cheaper than skipping above{' '}
                  <b className="mono">{pct(derived.breakEven, 1)}</b>. Real models are not perfect, so let the cost
                  curve below pick the actual cut-off.
                </span>
              </div>
            </div>

            <div className="lab-card lab-cost-dial">
              <div className="lab-card-kicker">
                <Gauge size={14} aria-hidden="true" /> Decision threshold
              </div>
              <div className="lab-dial-head">
                <span className="lab-dial-value mono">{threshold.toFixed(2)}</span>
                <span className="lab-dial-tag">
                  {threshold < 0.5 ? 'more aggressive' : threshold > 0.5 ? 'more cautious' : 'default cut-off'}
                </span>
              </div>
              <input
                className="lab-range"
                type="range"
                min="0.01"
                max="0.99"
                step="0.01"
                value={threshold}
                aria-label="Decision threshold"
                aria-valuetext={`Threshold ${threshold.toFixed(2)}`}
                onChange={(e) => setThreshold(COST_SIG, Number(e.target.value))}
              />
              <div className="lab-range-scale mono">
                <span>0.01 flag almost everyone</span>
                <span>0.50</span>
                <span>0.99 flag only near-certain</span>
              </div>
              <div className="lab-preset-grid">
                {[
                  { id: 'default', label: '0.50 default', t: 0.5, hint: 'The arbitrary library default' },
                  { id: 'cost', label: 'Min cost', t: derived.optimal.t, hint: `Cheapest expected bill at ${money(derived.optimal.cost)}` },
                  { id: 'f1', label: 'Max F1', t: derived.maxF1.t, hint: 'Equal-weight balance of precision and recall' },
                  { id: 'recall', label: 'Catch 90%', t: derived.catch90.t, hint: `Highest cut-off keeping recall ≥ 90% (actual ${pct(derived.catch90.recall, 1)})` },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={cx('lab-preset', Math.abs(p.t - threshold) < 0.006 && 'is-active')}
                    aria-pressed={Math.abs(p.t - threshold) < 0.006}
                    title={p.hint}
                    onClick={() => setT(p.t, p.label)}
                  >
                    <span>{p.label}</span>
                    <b className="mono">{p.t.toFixed(2)}</b>
                  </button>
                ))}
              </div>
              <div className="lab-dial-foot mono">
                {int(derived.cur.flagged)} of {int(derived.rows)} holdout rows flagged ({pct(derived.flaggedShare, 1)})
              </div>
            </div>
          </div>

          <div className="lab-stat-row">
            <div className="lab-stat is-rose">
              <span className="lab-stat-label mono">
                <Wallet size={12} aria-hidden="true" /> Expected cost at {threshold.toFixed(2)}
              </span>
              <span className="lab-stat-value">{money(derived.cur.cost)}</span>
              <span className="lab-stat-sub">
                {int(derived.cur.fn)} × {moneyFull(fnCost)} + {int(derived.cur.fp)} × {moneyFull(fpCost)}
              </span>
            </div>
            <div className="lab-stat is-teal">
              <span className="lab-stat-label mono">
                <Target size={12} aria-hidden="true" /> Churners caught · recall
              </span>
              <span className="lab-stat-value">{pct(derived.cur.recall, 1)}</span>
              <span className="lab-stat-sub">
                {int(derived.cur.tp)} of {int(derived.cur.tp + derived.cur.fn)} real churners flagged
              </span>
            </div>
            <div className="lab-stat is-blue">
              <span className="lab-stat-label mono">
                <Scale size={12} aria-hidden="true" /> Precision of alarms
              </span>
              <span className="lab-stat-value">{pct(derived.cur.precision, 1)}</span>
              <span className="lab-stat-sub">
                {int(derived.cur.fp)} wasted offers vs {int(derived.cur.tp)} true saves
              </span>
            </div>
            <div className="lab-stat is-amber">
              <span className="lab-stat-label mono">
                <CircleDollarSign size={12} aria-hidden="true" /> Versus the 0.50 default
              </span>
              <span className={cx('lab-stat-value', derived.savings >= 0 ? 'txt-teal' : 'txt-rose')}>
                {derived.savings >= 0 ? '+' : '−'}
                {money(Math.abs(derived.savings))}
              </span>
              <span className="lab-stat-sub">
                {derived.savings >= 0
                  ? `Saved vs ${money(derived.at50.cost)} at 0.50`
                  : `Costs more than ${money(derived.at50.cost)} at 0.50`}
              </span>
            </div>
          </div>

          <div className="lab-card lab-cost-chart-card">
            <div className="lab-chart-head">
              <div>
                <div className="lab-card-kicker">
                  <Gauge size={14} aria-hidden="true" /> Expected-cost curve · {modelMeta.name} · {int(derived.rows)} holdout rows
                </div>
                <p className="lab-chart-sub">
                  Cost = missed churners × {moneyFull(fnCost)} + false alarms × {moneyFull(fpCost)}. Hover any
                  threshold to see the bill.
                </p>
              </div>
              <div className="lab-chart-badges">
                <span className="lab-chip is-teal">
                  Min cost at {derived.optimal.t.toFixed(2)} · {money(derived.optimal.cost)}
                </span>
                <span className="lab-chip">Default 0.50 · {money(derived.at50.cost)}</span>
              </div>
            </div>
            <div style={{ width: '100%', height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={derived.costed} margin={{ top: 16, right: 24, left: 4, bottom: 12 }}>
                  <CartesianGrid {...GRID} />
                  <XAxis
                    dataKey="t"
                    {...AXIS}
                    ticks={SWEEP_TICKS}
                    tickFormatter={(v) => Number(v).toFixed(1)}
                    label={{ value: 'decision threshold', position: 'insideBottom', offset: -8, fill: COLORS.axis, fontSize: 11 }}
                  />
                  <YAxis {...AXIS} width={64} tickFormatter={(v) => money(v)} />
                  <Tooltip content={<CostTip fnCost={fnCost} fpCost={fpCost} />} cursor={{ stroke: 'rgba(0,59,27,0.18)', strokeDasharray: '4 4' }} />
                  <ReferenceLine x={0.5} stroke={COLORS.slate} strokeDasharray="5 4" strokeWidth={1.4} />
                  <ReferenceLine
                    x={derived.optimal.t}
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
                    activeDot={{ r: 5.5, fill: COLORS.rose, stroke: '#fff', strokeWidth: 2 }}
                    animationDuration={350}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lab-confusion" role="group" aria-label="Confusion counts at the current threshold">
            <div className="lab-confusion-cell is-teal">
              <span className="mono">TP</span>
              <b>{int(derived.cur.tp)}</b>
              <small>churners flagged · saved</small>
            </div>
            <div className="lab-confusion-cell is-amber">
              <span className="mono">FN</span>
              <b>{int(derived.cur.fn)}</b>
              <small>churners missed</small>
            </div>
            <div className="lab-confusion-cell is-blue">
              <span className="mono">FP</span>
              <b>{int(derived.cur.fp)}</b>
              <small>wasted offers</small>
            </div>
            <div className="lab-confusion-cell is-slate">
              <span className="mono">TN</span>
              <b>{int(derived.cur.tn)}</b>
              <small>stayers left alone</small>
            </div>
          </div>

          <p className="lab-footnote">
            At this cut-off each holdout customer costs <b>{money(derived.cur.cost / Math.max(1, derived.rows))}</b>{' '}
            versus <b>{money(derived.at50.cost / Math.max(1, derived.rows))}</b> at the 0.50 default. Min cost and
            Max F1 disagree once a missed churner costs far more than a wasted offer — F1 treats both errors as
            equally important, which is a convention, not a business fact.
          </p>
        </>
      )}
    </section>
  );
}
