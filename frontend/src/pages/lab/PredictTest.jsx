import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Gauge,
  Info,
  RotateCcw,
  ShieldCheck,
  Siren,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { api } from '../../api.js';
import { useLab } from '../../state.jsx';
import { PinNote } from '../../components/chrome.jsx';
import { clamp, cx, fixed, int, pct, pp, riskBand } from '../../lib/format.js';

const RATIOS = ['spend_per_month', 'support_calls_per_month', 'delay_per_usage'];
const PRED_SIG = 'pin:predict:clean_cohort:ratios:nobins';
const TREE_MODELS = ['hist_gb', 'xgboost', 'random_forest', 'decision_tree'];

const NUMERIC_FIELDS = [
  { key: 'age', col: 'Age', label: 'Age', unit: 'years', min: 18, max: 65, step: 1 },
  { key: 'tenure', col: 'Tenure', label: 'Tenure', unit: 'months', min: 1, max: 60, step: 1 },
  { key: 'usage_frequency', col: 'Usage Frequency', label: 'Usage Frequency', unit: 'times', min: 1, max: 30, step: 1 },
  { key: 'support_calls', col: 'Support Calls', label: 'Support Calls', unit: 'calls', min: 0, max: 10, step: 1 },
  { key: 'payment_delay', col: 'Payment Delay', label: 'Payment Delay', unit: 'days', min: 0, max: 30, step: 1 },
  { key: 'total_spend', col: 'Total Spend', label: 'Total Spend', unit: '$', min: 100, max: 1000, step: 5 },
  { key: 'last_interaction', col: 'Last Interaction', label: 'Last Interaction', unit: 'days ago', min: 1, max: 30, step: 1 },
];

const CATEGORY_FIELDS = [
  { key: 'gender', col: 'Gender', label: 'Gender' },
  { key: 'subscription_type', col: 'Subscription Type', label: 'Subscription Type' },
  { key: 'contract_length', col: 'Contract Length', label: 'Contract Length' },
];

const DEFAULTS = {
  age: 40,
  gender: 'Female',
  tenure: 30,
  usage_frequency: 15,
  support_calls: 3,
  payment_delay: 12,
  subscription_type: 'Standard',
  contract_length: 'Quarterly',
  total_spend: 600,
  last_interaction: 12,
};

const FALLBACK_RANGES = {
  Age: { min: 18, max: 65, median: 40 },
  Tenure: { min: 1, max: 60, median: 30 },
  'Usage Frequency': { min: 1, max: 30, median: 15 },
  'Support Calls': { min: 0, max: 10, median: 3 },
  'Payment Delay': { min: 0, max: 30, median: 12 },
  'Total Spend': { min: 100, max: 1000, median: 600 },
  'Last Interaction': { min: 1, max: 30, median: 12 },
};

function buildPresets(ranges) {
  const r = (col) => ({ ...FALLBACK_RANGES[col], ...(ranges?.[col] || {}) });
  const age = r('Age');
  const tenure = r('Tenure');
  const usage = r('Usage Frequency');
  const calls = r('Support Calls');
  const delay = r('Payment Delay');
  const spend = r('Total Spend');
  const last = r('Last Interaction');
  return {
    atRisk: {
      label: 'At-risk profile',
      blurb: 'Lots of support calls, late payment, low usage, monthly contract.',
      values: {
        age: Math.round(age.min + (age.max - age.min) * 0.3),
        gender: 'Male',
        tenure: Math.round(tenure.min + (tenure.max - tenure.min) * 0.12),
        usage_frequency: Math.round(usage.min + (usage.max - usage.min) * 0.1),
        support_calls: Math.round(calls.max),
        payment_delay: Math.round(delay.min + (delay.max - delay.min) * 0.9),
        subscription_type: 'Basic',
        contract_length: 'Monthly',
        total_spend: Math.round((spend.min + (spend.max - spend.min) * 0.15) / 5) * 5,
        last_interaction: Math.round(last.min + (last.max - last.min) * 0.75),
      },
    },
    typical: {
      label: 'Typical customer',
      blurb: 'Median numeric values and middle-of-the-road categories.',
      values: {
        age: Math.round(age.median),
        gender: 'Female',
        tenure: Math.round(tenure.median),
        usage_frequency: Math.round(usage.median),
        support_calls: Math.round(calls.median),
        payment_delay: Math.round(delay.median),
        subscription_type: 'Standard',
        contract_length: 'Quarterly',
        total_spend: Math.round(spend.median / 5) * 5,
        last_interaction: Math.round(last.median),
      },
    },
    loyal: {
      label: 'Loyal regular',
      blurb: 'Long tenure, heavy usage, almost no friction, premium plan.',
      values: {
        age: Math.round(age.min + (age.max - age.min) * 0.55),
        gender: 'Female',
        tenure: Math.round(tenure.min + (tenure.max - tenure.min) * 0.85),
        usage_frequency: Math.round(usage.min + (usage.max - usage.min) * 0.9),
        support_calls: Math.round(calls.min),
        payment_delay: Math.round(delay.min),
        subscription_type: 'Premium',
        contract_length: 'Annual',
        total_spend: Math.round((spend.min + (spend.max - spend.min) * 0.85) / 5) * 5,
        last_interaction: Math.round(last.min + (last.max - last.min) * 0.15),
      },
    },
  };
}

function clampForm(values, ranges, categories) {
  const next = { ...values };
  for (const f of NUMERIC_FIELDS) {
    const raw = Number(next[f.key]);
    const rr = ranges?.[f.col];
    const lo = Math.max(f.min, rr ? Math.ceil(rr.min) : f.min);
    const hi = Math.min(f.max, rr ? Math.floor(rr.max) : f.max);
    next[f.key] = clamp(Number.isFinite(raw) ? raw : DEFAULTS[f.key], lo, hi);
  }
  for (const f of CATEGORY_FIELDS) {
    const opts = categories?.[f.col] || [];
    if (opts.length && !opts.includes(next[f.key])) next[f.key] = opts[0];
  }
  return next;
}

const GAUGE_COLORS = { teal: '#14532D', amber: '#C06A00', rose: '#BA1A1A', slate: '#7C877E' };

function GaugeArc({ probability, threshold, tone }) {
  const w = 280;
  const h = 168;
  const cx = w / 2;
  const cy = 138;
  const r = 98;
  const p = clamp(probability ?? 0, 0, 1);
  const t = clamp(threshold ?? 0.5, 0.01, 0.99);
  const polar = (angleDeg, radius = r) => {
    const a = (angleDeg * Math.PI) / 180;
    return { x: cx + radius * Math.cos(a), y: cy - radius * Math.sin(a) };
  };
  const arcPath = (from, to) => {
    const start = polar(from);
    const end = polar(to);
    const large = Math.abs(from - to) > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };
  const endAngle = 180 - p * 180;
  const thresholdAngle = 180 - t * 180;
  const thresholdOuter = polar(thresholdAngle, r + 11);
  const thresholdInner = polar(thresholdAngle, r - 11);
  const needle = polar(endAngle, r - 18);
  const color = GAUGE_COLORS[tone] || GAUGE_COLORS.teal;

  return (
    <svg
      className="lab-gauge-svg"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`Predicted churn risk ${Math.round(p * 100)} percent, flag threshold ${t.toFixed(2)}`}
    >
      <defs>
        <linearGradient id="lab-gauge-track" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#14532D" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#C06A00" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#BA1A1A" stopOpacity="0.9" />
        </linearGradient>
      </defs>
      <path d={arcPath(180, 0)} fill="none" stroke="url(#lab-gauge-track)" strokeWidth="10" strokeLinecap="round" opacity="0.24" />
      {p > 0.005 ? (
        <path
          d={arcPath(180, Math.max(endAngle, 0.5))}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          className="lab-gauge-progress"
        />
      ) : null}
      <line x1={thresholdInner.x} y1={thresholdInner.y} x2={thresholdOuter.x} y2={thresholdOuter.y} stroke="#7C877E" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx={thresholdOuter.x} cy={thresholdOuter.y} r="3.2" fill="#FFFFFF" stroke="#7C877E" strokeWidth="1.6" />
      <circle cx={needle.x} cy={needle.y} r="5" fill="#FFFFFF" stroke={color} strokeWidth="3" />
      <text x="30" y={h - 8} className="lab-gauge-scale" textAnchor="middle">0%</text>
      <text x={w / 2} y="18" className="lab-gauge-scale" textAnchor="middle">50%</text>
      <text x={w - 30} y={h - 8} className="lab-gauge-scale" textAnchor="middle">100%</text>
    </svg>
  );
}

function fmtValue(v) {
  if (typeof v === 'string') return v;
  return Math.abs(Number(v)) >= 100 ? fixed(v, 0) : fixed(v, 1);
}

function ContributionRow({ c, maxAbs }) {
  const positive = c.delta >= 0;
  const frac = clamp(Math.abs(c.delta) / Math.max(maxAbs, 0.01), 0.03, 1);
  const dir = c.delta > 0.0005 ? 'up' : c.delta < -0.0005 ? 'down' : 'flat';
  return (
    <div
      className="lab-contrib-row"
      title={`${c.feature}: this customer ${fmtValue(c.value)} vs typical ${fmtValue(c.reference)} — swap that one field and re-score: ${pp(c.delta, 1)}`}
    >
      <span className="lab-contrib-name">{c.feature}</span>
      <span className="lab-contrib-vals mono">
        {fmtValue(c.reference)} <ArrowRight size={10} aria-hidden="true" /> <b>{fmtValue(c.value)}</b>
      </span>
      <span className="lab-contrib-track" aria-hidden="true">
        <span
          className={cx('lab-contrib-fill', positive ? 'is-pos' : 'is-neg')}
          style={{ width: `${frac * 100}%` }}
        />
      </span>
      <span className={cx('lab-contrib-delta mono', `is-${dir}`)}>{pp(c.delta, 1)}</span>
    </div>
  );
}

export default function PredictTest() {
  const { meta, state, setPredictModel, setThreshold } = useLab();
  const ranges = meta.ranges?.clean_cohort;
  const categories = meta.categories;
  const models = meta.arenaModels;
  const rawSelected = state.predictModels?.[PRED_SIG] || 'logreg';
  const selected = models.some((m) => m.id === rawSelected) ? rawSelected : 'logreg';
  const modelMeta = models.find((m) => m.id === selected) || models[0];
  const treeLike = TREE_MODELS.includes(selected);

  const rawT = state.thresholds?.[PRED_SIG];
  const threshold = clamp(Math.round((rawT ?? 0.5) * 100) / 100, 0.01, 0.99);
  const fnCost = Math.max(0, Number(state.costs?.fn) || 0);
  const fpCost = Math.max(0, Number(state.costs?.fp) || 0);

  const presets = useMemo(() => buildPresets(ranges), [ranges]);
  const [preset, setPreset] = useState('atRisk');
  const [form, setForm] = useState(() => clampForm(buildPresets(ranges).atRisk.values, ranges, categories));
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);
  const reqId = useRef(0);

  useEffect(() => {
    setForm((prev) => clampForm(prev, ranges, categories));
  }, [ranges, categories]);

  const payload = useMemo(
    () => ({
      strategy: 'clean_cohort',
      model: selected,
      features: [...RATIOS].sort(),
      bin_numeric: false,
      threshold,
      ...form,
    }),
    [selected, threshold, form],
  );
  const payloadKey = JSON.stringify(payload);

  useEffect(() => {
    const id = ++reqId.current;
    setPending(true);
    setError(null);
    const timer = window.setTimeout(() => {
      api
        .predict(payload)
        .then((res) => {
          if (reqId.current !== id) return;
          setResult(res);
          setPending(false);
        })
        .catch((err) => {
          if (reqId.current !== id) return;
          setResult(null);
          setError(err.message);
          setPending(false);
        });
    }, 240);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey, nonce]);

  const applyPreset = (key) => {
    setPreset(key);
    setForm(clampForm(presets[key].values, ranges, categories));
  };

  const setField = (key, value) => {
    setPreset(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const onRandom = () => {
    const next = {};
    for (const f of NUMERIC_FIELDS) {
      const rr = ranges?.[f.col];
      const lo = Math.max(f.min, rr ? Math.ceil(rr.min) : f.min);
      const hi = Math.min(f.max, rr ? Math.floor(rr.max) : f.max);
      next[f.key] = Math.round(lo + Math.random() * (hi - lo));
    }
    for (const f of CATEGORY_FIELDS) {
      const opts = categories?.[f.col] || [DEFAULTS[f.key]];
      next[f.key] = opts[Math.floor(Math.random() * opts.length)];
    }
    setPreset(null);
    setForm(clampForm(next, ranges, categories));
  };

  const band = riskBand(result?.probability);
  const p = result?.probability ?? 0;
  const flagCost = (1 - p) * fpCost;
  const skipCost = p * fnCost;
  const breakEven = fnCost + fpCost > 0 ? fpCost / (fnCost + fpCost) : 0.5;
  const topPos = result?.contributions?.filter((c) => c.delta > 0.001).slice(0, 3) || [];
  const topNeg = result?.contributions?.filter((c) => c.delta < -0.001).slice(0, 3) || [];
  const contributions = result?.contributions?.slice(0, 7) || [];
  const maxAbs = contributions.reduce((m, c) => Math.max(m, Math.abs(c.delta)), 0.01);

  return (
    <section id="lab-predict" className="lab-test glass-node" aria-labelledby="lab-predict-title">
      <header className="lab-test-head">
        <div className="lab-test-kicker mono">
          <span>Test 03</span>
          <span className="lab-test-dot" aria-hidden="true" />
          <span>Predictor</span>
        </div>
        <div className="lab-test-head-row">
          <div>
            <h3 id="lab-predict-title" className="lab-test-title">
              Type in one customer. Watch the score and the reasons move.
            </h3>
            <p className="lab-test-lede">
              Every slider sends the raw fields to <code>/api/predict</code>, which engineers the ratios, scores the
              row through its precomputed saved pipeline and reports how much each field moved risk versus a typical
              customer.
            </p>
          </div>
          <a className="lab-text-link" href="/article#ch-one-customer">
            Walk through one customer →
          </a>
        </div>
      </header>

      <div className="lab-pin-bar">
        <PinNote>
          Pinned: clean cohort · {RATIOS.length} ratios · no bins · LogReg by default
        </PinNote>
        <div className="lab-pills" role="group" aria-label="Scoring model">
          {models.map((mo) => (
            <button
              key={mo.id}
              type="button"
              className={cx('lab-pill', selected === mo.id && 'is-active')}
              aria-pressed={selected === mo.id}
              title={`${mo.name} · ${mo.family}`}
              onClick={() => {
                if (selected !== mo.id) setPredictModel(PRED_SIG, mo.id);
              }}
            >
              {mo.short}
            </button>
          ))}
        </div>
      </div>

      {treeLike ? (
        <div className="lab-warn" role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            <b>{modelMeta.name} saturates on the clean cohort.</b> Its probabilities jump between near 0 and near 1,
            so the gauge flips like a switch and the explanation bars are dominated by one field. Switch to{' '}
            <b>LogReg</b> above for graded risk scores.
          </div>
        </div>
      ) : null}

      <div className="lab-predict-grid">
        <div className="lab-card lab-form">
          <div className="lab-form-head">
            <div>
              <div className="lab-card-kicker">
                <UserRound size={14} aria-hidden="true" /> One customer, ten raw fields
              </div>
              <p className="lab-form-sub">
                Clean-cohort ranges and medians are read from the training file. Drag, type, or load a profile.
              </p>
            </div>
            <button type="button" className="lab-btn small" onClick={onRandom}>
              <RotateCcw size={13} aria-hidden="true" /> Randomise
            </button>
          </div>

          <div className="lab-presets" role="group" aria-label="Customer presets">
            {Object.entries(presets).map(([key, pr]) => (
              <button
                key={key}
                type="button"
                className={cx('lab-preset-card', preset === key && 'is-active')}
                aria-pressed={preset === key}
                title={pr.blurb}
                onClick={() => applyPreset(key)}
              >
                {pr.label}
              </button>
            ))}
          </div>

          <div className="lab-form-grid">
            {NUMERIC_FIELDS.map((f) => {
              const rr = ranges?.[f.col];
              const lo = Math.max(f.min, rr ? Math.ceil(rr.min) : f.min);
              const hi = Math.min(f.max, rr ? Math.floor(rr.max) : f.max);
              const val = Number(form[f.key]);
              return (
                <div className="lab-field" key={f.key}>
                  <div className="lab-field-top">
                    <label htmlFor={`pred-${f.key}`} className="lab-field-label">
                      {f.label}
                    </label>
                    <span className="lab-field-num">
                      <input
                        id={`pred-${f.key}`}
                        className="mono"
                        type="number"
                        min={lo}
                        max={hi}
                        step={f.step}
                        value={Number.isFinite(val) ? val : ''}
                        onChange={(e) => {
                          const v = e.target.value === '' ? lo : Number(e.target.value);
                          setField(f.key, clamp(v, lo, hi));
                        }}
                      />
                      <small>{f.unit}</small>
                    </span>
                  </div>
                  <input
                    className="lab-range"
                    type="range"
                    min={lo}
                    max={hi}
                    step={f.step}
                    value={clamp(val, lo, hi)}
                    aria-label={f.label}
                    aria-valuetext={
                      f.unit === '$' ? `$${clamp(val, lo, hi)}` : `${clamp(val, lo, hi)} ${f.unit}`
                    }
                    onChange={(e) => setField(f.key, Number(e.target.value))}
                  />
                  <div className="lab-field-scale mono">
                    <span>{lo}</span>
                    {rr?.median != null ? <span>median {fixed(rr.median, 0)}</span> : <span />}
                    <span>{hi}</span>
                  </div>
                </div>
              );
            })}

            {CATEGORY_FIELDS.map((f) => {
              const opts = categories?.[f.col] || [];
              return (
                <div className="lab-field lab-field-cat" key={f.key}>
                  <div className="lab-field-top">
                    <span className="lab-field-label" id={`pred-${f.key}-label`}>
                      {f.label}
                    </span>
                  </div>
                  <div className="lab-cat-row" role="group" aria-labelledby={`pred-${f.key}-label`}>
                    {opts.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className={cx('lab-pill', form[f.key] === opt && 'is-active')}
                        aria-pressed={form[f.key] === opt}
                        onClick={() => setField(f.key, opt)}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lab-predict-side">
          <div
            className={cx('lab-card lab-result', `is-${band.tone}`, pending && 'is-updating')}
            aria-busy={pending}
          >
            <div className="lab-result-head">
              <div>
                <div className="lab-card-kicker">
                  <Gauge size={14} aria-hidden="true" /> Predicted churn risk
                </div>
                <div className="lab-result-prob-line" aria-live="polite" aria-atomic="true">
                  <span className={cx('lab-result-prob mono', `txt-${band.tone}`)}>
                    {result ? pct(result.probability, 1) : '—'}
                  </span>
                  <span className={cx('lab-band', `is-${band.tone}`)}>
                    {result ? band.label : error ? 'unavailable' : 'scoring'}
                  </span>
                  {pending ? (
                    <span className="lab-result-pending mono" role="status">
                      <span className="lab-spinner" aria-hidden="true" /> updating
                    </span>
                  ) : null}
                </div>
              </div>
              <div className={cx('lab-flag-badge', result?.flagged ? 'is-flagged' : 'is-clear')}>
                {result ? (
                  result.flagged ? (
                    <>
                      <Siren size={15} aria-hidden="true" /> Flagged · {pct(result.probability, 1)} ≥ {result.threshold.toFixed(2)}
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={15} aria-hidden="true" /> Not flagged · {pct(result.probability, 1)} &lt;{' '}
                      {result.threshold.toFixed(2)}
                    </>
                  )
                ) : (
                  'Scoring…'
                )}
              </div>
            </div>

            {error ? (
              <div className="lab-warn is-error" role="alert">
                <TriangleAlert size={16} aria-hidden="true" />
                <div>
                  <b>Prediction failed.</b> {error}
                  <button type="button" className="lab-btn small" onClick={() => setNonce((n) => n + 1)}>
                    Retry
                  </button>
                </div>
              </div>
            ) : null}

            <div className="lab-gauge-wrap">
              <GaugeArc probability={result?.probability ?? 0} threshold={threshold} tone={band.tone} />
              <div className="lab-gauge-caption mono">
                <span>
                  <i className="lab-gauge-tick" aria-hidden="true" /> flag threshold {threshold.toFixed(2)}
                </span>
                <span>
                  typical customer baseline{' '}
                  <b>{result ? pct(result.baselineProbability ?? 0, 1) : '—'}</b>
                </span>
              </div>
            </div>

            <div className="lab-flag-slider">
              <label htmlFor="pred-threshold" className="lab-mini-label mono">
                Flag at or above risk
              </label>
              <div className="lab-flag-slider-row">
                <input
                  id="pred-threshold"
                  className="lab-range"
                  type="range"
                  min="0.01"
                  max="0.99"
                  step="0.01"
                  value={threshold}
                  aria-valuetext={`Flag at or above ${threshold.toFixed(2)}`}
                  onChange={(e) => setThreshold(PRED_SIG, Number(e.target.value))}
                />
                <b className="mono">{threshold.toFixed(2)}</b>
              </div>
              <span className="lab-flag-slider-note">
                Break-even with your costs is <b className="mono">{pct(breakEven, 1)}</b> (miss {int(fnCost)} · offer{' '}
                {int(fpCost)}).
              </span>
            </div>

            {result ? (
              <>
                <div className="lab-cost-compare">
                  <div className={cx('lab-cost-box', result.flagged && 'is-on')}>
                    <span className="lab-cost-box-tag">
                      <Siren size={12} aria-hidden="true" /> If you flag
                    </span>
                    <b className="mono">${int(Math.round(flagCost))}</b>
                    <small>
                      expected waste = (1 − {pct(p, 1)}) × ${int(fpCost)} offer
                    </small>
                  </div>
                  <div className={cx('lab-cost-box', !result.flagged && 'is-on')}>
                    <span className="lab-cost-box-tag">
                      <TriangleAlert size={12} aria-hidden="true" /> If you skip
                    </span>
                    <b className="mono">${int(Math.round(skipCost))}</b>
                    <small>
                      expected loss = {pct(p, 1)} × ${int(fnCost)} lifetime value
                    </small>
                  </div>
                </div>
                <p className="lab-result-reason">
                  {result.flagged ? (
                    <>
                      <b>Why flagged:</b> the score {pct(p, 1)} clears your {threshold.toFixed(2)} cut-off.{' '}
                      {topPos.length
                        ? `Biggest risk drivers vs a typical customer: ${topPos.map((c) => `${c.feature} (${pp(c.delta, 1)})`).join(', ')}.`
                        : 'No single field pushes risk far above a typical customer.'}
                    </>
                  ) : (
                    <>
                      <b>Why not flagged:</b> the score {pct(p, 1)} stays below your {threshold.toFixed(2)} cut-off.{' '}
                      {topNeg.length
                        ? `Protective factors vs a typical customer: ${topNeg.map((c) => `${c.feature} (${pp(c.delta, 1)})`).join(', ')}.`
                        : topPos.length
                          ? `Risk is pulled up mainly by ${topPos.map((c) => `${c.feature} (${pp(c.delta, 1)})`).join(', ')}, but not past the cut-off.`
                          : 'The profile looks much like a typical customer.'}
                    </>
                  )}
                </p>
              </>
            ) : (
              <p className="lab-result-reason lab-muted">Sending this row through the saved pipeline…</p>
            )}
          </div>

          <div className={cx('lab-card lab-contrib', pending && result && 'is-updating')}>
            <div className="lab-card-kicker">
              <Info size={14} aria-hidden="true" /> What moved the score
            </div>
            <p className="lab-contrib-sub">
              Replace one field with the typical customer’s value, re-score, and take the difference. It is a what-if
              sensitivity, not proof of cause.
            </p>
            {contributions.length ? (
              <div className="lab-contrib-list">
                {contributions.map((c) => (
                  <ContributionRow key={c.feature} c={c} maxAbs={maxAbs} />
                ))}
              </div>
            ) : (
              <div className="lab-contrib-skeleton" aria-hidden="true">
                <span className="site-shimmer" />
                <span className="site-shimmer" />
                <span className="site-shimmer" />
                <span className="site-shimmer" />
              </div>
            )}
            <div className="lab-contrib-key mono">
              <span>
                <i className="lab-dot is-rose" aria-hidden="true" /> raises risk
              </span>
              <span>
                <i className="lab-dot is-teal" aria-hidden="true" /> lowers risk
              </span>
              <span>pp = percentage points vs typical</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
