import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Rocket,
  UserRound,
  ShieldCheck,
  TriangleAlert,
  ArrowRight,
  Sparkles,
  Braces,
  Gauge,
  RotateCcw,
  Siren,
  CircleDollarSign,
  Info,
  Minus,
  TrendingUp,
  TrendingDown,
  Users,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab, navigateTo } from '../state.jsx';
import {
  StageHeader,
  Card,
  Callout,
  Checkpoint,
  PageNav,
  Badge,
  SectionTitle,
  ErrorNote,
  Spinner,
} from '../components/ui.jsx';
import { Term, HoverPreview, Disclosure, CopyButton, toast } from '../components/interactive.jsx';
import { pct, fixed, int, cx, riskBand, pp, clamp, signed, settingsSig } from '../lib/format.js';

const NUMERIC_FIELDS = [
  { key: 'age', col: 'Age', label: 'Age', unit: 'years', min: 18, max: 65, step: 1, hint: 'Customer age in years.' },
  { key: 'tenure', col: 'Tenure', label: 'Tenure', unit: 'months', min: 1, max: 60, step: 1, hint: 'How long they have been a subscriber.' },
  {
    key: 'usage_frequency',
    col: 'Usage Frequency',
    label: 'Usage Frequency',
    unit: 'times / period',
    min: 1,
    max: 30,
    step: 1,
    hint: 'How often they used the service in the last billing period.',
  },
  {
    key: 'support_calls',
    col: 'Support Calls',
    label: 'Support Calls',
    unit: 'calls',
    min: 0,
    max: 10,
    step: 1,
    hint: 'Calls made to customer support. Watch the cliff at 5 in the EDA.',
  },
  {
    key: 'payment_delay',
    col: 'Payment Delay',
    label: 'Payment Delay',
    unit: 'days',
    min: 0,
    max: 30,
    step: 1,
    hint: 'Days past due on the latest payment.',
  },
  {
    key: 'total_spend',
    col: 'Total Spend',
    label: 'Total Spend',
    unit: '$',
    min: 100,
    max: 1000,
    step: 5,
    hint: 'Total amount spent with the company so far.',
  },
  {
    key: 'last_interaction',
    col: 'Last Interaction',
    label: 'Last Interaction',
    unit: 'days ago',
    min: 1,
    max: 30,
    step: 1,
    hint: 'Days since the last interaction with the company.',
  },
];

const CATEGORY_FIELDS = [
  { key: 'gender', col: 'Gender', label: 'Gender', hint: 'Male / Female — encoded one-hot, never as an ordinal number.' },
  {
    key: 'subscription_type',
    col: 'Subscription Type',
    label: 'Subscription Type',
    hint: 'Basic / Standard / Premium — three unordered tiers.',
  },
  {
    key: 'contract_length',
    col: 'Contract Length',
    label: 'Contract Length',
    hint: 'Monthly / Quarterly / Annual — commitment length.',
  },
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

function buildPresets(ranges) {
  const r = (col, fallback) => ranges?.[col] || fallback;
  const pick = (col, mode, fallback) => {
    const rr = r(col, fallback);
    if (mode === 'min') return Math.round(rr.min);
    if (mode === 'max') return Math.round(rr.max);
    if (mode === 'low') return Math.round(rr.min + (rr.max - rr.min) * 0.2);
    if (mode === 'high') return Math.round(rr.min + (rr.max - rr.min) * 0.8);
    return Math.round(rr.median);
  };
  const age = r('Age', { min: 18, max: 65, median: 40 });
  const tenure = r('Tenure', { min: 1, max: 60, median: 30 });
  const usage = r('Usage Frequency', { min: 1, max: 30, median: 15 });
  const calls = r('Support Calls', { min: 0, max: 10, median: 3 });
  const delay = r('Payment Delay', { min: 0, max: 30, median: 12 });
  const spend = r('Total Spend', { min: 100, max: 1000, median: 600 });
  const last = r('Last Interaction', { min: 1, max: 30, median: 12 });
  return {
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
    high: {
      label: 'At-risk profile',
      blurb: 'Frustrated, late payer, low usage, monthly contract.',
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
    loyal: {
      label: 'Loyal regular',
      blurb: 'Long tenure, heavy usage, no friction, annual plan.',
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

function defaultModelFor(state, sig, winnerInfo) {
  return state.predictModels[sig] || winnerInfo?.winner?.model?.id || 'hist_gb';
}

function GaugeArc({ probability, threshold, tone }) {
  const w = 260;
  const h = 158;
  const cx = w / 2;
  const cy = 132;
  const r = 96;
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
  const needle = polar(180 - p * 180, r - 18);
  const colors = { teal: '#14532D', amber: '#C06A00', rose: '#BA1A1A', slate: '#7C877E' };
  const color = colors[tone] || colors.teal;

  return (
    <svg className="gauge-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Churn risk ${Math.round(p * 100)} percent`}>
      <defs>
        <linearGradient id="gauge-track" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#14532D" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#C06A00" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#BA1A1A" stopOpacity="0.9" />
        </linearGradient>
        <filter id="gauge-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <path d={arcPath(180, 0)} fill="none" stroke="url(#gauge-track)" strokeWidth="10" strokeLinecap="round" opacity="0.22" />
      {p > 0.005 ? (
        <path
          d={arcPath(180, Math.max(endAngle, 0.5))}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          filter="url(#gauge-glow)"
          className="gauge-progress"
        />
      ) : null}
      {/* threshold tick */}
      <line x1={thresholdInner.x} y1={thresholdInner.y} x2={thresholdOuter.x} y2={thresholdOuter.y} stroke="#7C877E" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx={thresholdOuter.x} cy={thresholdOuter.y} r="3" fill="#FFFFFF" stroke="#7C877E" strokeWidth="1.6" />
      {/* needle dot */}
      <circle cx={needle.x} cy={needle.y} r="5" fill="#FFFFFF" stroke={color} strokeWidth="3" />
      <text x="24" y={h - 6} className="gauge-scale" textAnchor="middle">0%</text>
      <text x={w / 2} y="18" className="gauge-scale" textAnchor="middle">50%</text>
      <text x={w - 24} y={h - 6} className="gauge-scale" textAnchor="middle">100%</text>
    </svg>
  );
}

function ContributionRow({ c }) {
  const isCat = typeof c.value === 'string';
  const fmt = (v) => {
    if (typeof v === 'string') return v;
    return Math.abs(v) >= 100 ? fixed(v, 0) : fixed(v, 1);
  };
  const dir = c.delta > 0.0005 ? 'up' : c.delta < -0.0005 ? 'down' : 'flat';
  return (
    <HoverPreview
      block
      preview={
        <div className="cp-card">
          <div className="cp-title">{c.feature}</div>
          <div className="cp-row">
            <span>This customer</span>
            <b className={isCat ? '' : 'mono'}>{fmt(c.value)}</b>
          </div>
          <div className="cp-row">
            <span>Typical customer</span>
            <b className={isCat ? '' : 'mono'}>{fmt(c.reference)}</b>
          </div>
          <div className="cp-row">
            <span>Risk change vs typical</span>
            <b className={cx('mono', dir === 'up' ? 'txt-rose' : dir === 'down' ? 'txt-teal' : '')}>{pp(c.delta, 1)}</b>
          </div>
          <p className="cp-text">
            Method: replace only this column with the typical customer’s value, re-score, and take the difference.
            Other columns stay as they are, so interactions are shared across features — and it is a what-if
            sensitivity, not proof of cause.
          </p>
        </div>
      }
    >
      <div className={cx('contrib-row', `dir-${dir}`)}>
        <span className="contrib-name">{c.feature}</span>
        <span className="contrib-vals mono">
          {fmt(c.reference)} <ArrowRight size={10} /> <b>{fmt(c.value)}</b>
        </span>
        <span className="contrib-val mono">{pp(c.delta, 1)}</span>
      </div>
    </HoverPreview>
  );
}

function DivergingBars({ contributions }) {
  const maxAbs = Math.max(...contributions.map((c) => Math.abs(c.delta)), 0.01);
  return (
    <div className="contrib-chart">
      <div className="contrib-axis">
        <span>◀ lowers risk</span>
        <span className="contrib-axis-center">typical customer</span>
        <span>raises risk ▶</span>
      </div>
      {contributions.map((c) => {
        const frac = clamp(Math.abs(c.delta) / maxAbs, 0, 1);
        const positive = c.delta >= 0;
        const isCat = typeof c.value === 'string';
        const fmt = (v) => (typeof v === 'string' ? v : Math.abs(v) >= 100 ? fixed(v, 0) : fixed(v, 1));
        return (
          <HoverPreview
            key={c.feature}
            block
            preview={
              <div className="cp-card">
                <div className="cp-title">{c.feature}</div>
                <div className="cp-row">
                  <span>This customer</span>
                  <b className={isCat ? '' : 'mono'}>{fmt(c.value)}</b>
                </div>
                <div className="cp-row">
                  <span>Typical customer</span>
                  <b className={isCat ? '' : 'mono'}>{fmt(c.reference)}</b>
                </div>
                <div className="cp-row">
                  <span>Risk change vs typical</span>
                  <b className={cx('mono', positive ? 'txt-rose' : 'txt-teal')}>{pp(c.delta, 1)}</b>
                </div>
                <p className="cp-text">
                  Replace this column with the typical value (median for numbers, most common category), re-score,
                  and take the difference. Other columns stay as they are.
                </p>
              </div>
            }
          >
            <div className="diverging-row">
              <div className="diverging-label">
                <span>{c.feature}</span>
                <small className="mono">
                  {fmt(c.reference)} <ArrowRight size={10} /> {fmt(c.value)}
                </small>
              </div>
              <div className="diverging-track">
                <span className="diverging-center" />
                <span
                  className={cx('diverging-fill', positive ? 'pos' : 'neg')}
                  style={{
                    width: `${Math.max(1.5, frac * 50)}%`,
                    left: positive ? '50%' : `${50 - Math.max(1.5, frac * 50)}%`,
                  }}
                />
              </div>
              <span className={cx('diverging-val mono', positive ? 'pos' : 'neg')}>{pp(c.delta, 1)}</span>
            </div>
          </HoverPreview>
        );
      })}
    </div>
  );
}

export default function Predict() {
  const { meta, settings, state, sig, winnerInfo, currentRuns, setPredictModel, setThreshold } = useLab();
  const strategy = settings.strategy;
  const ranges = meta.ranges?.[strategy];
  const categories = meta.categories;
  const models = meta.arenaModels;
  const selected = defaultModelFor(state, sig, winnerInfo);
  const modelMeta = models.find((m) => m.id === selected) || models[0];
  const winnerId = winnerInfo?.winner?.model?.id;
  const threshold = clamp(Math.round((state.thresholds[sig] ?? 0.5) * 100) / 100, 0.01, 0.99);
  const fnCost = Number(state.costs.fn) || 0;
  const fpCost = Number(state.costs.fp) || 0;

  const presets = useMemo(() => buildPresets(ranges), [ranges]);
  const [preset, setPreset] = useState('typical');
  const [form, setForm] = useState(() => clampForm(DEFAULTS, ranges, categories));
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const reqId = useRef(0);

  // When the strategy changes, re-clamp the form to the new training ranges.
  useEffect(() => {
    setForm((prev) => clampForm(prev, ranges, categories));
  }, [ranges, categories]);

  const payload = useMemo(
    () => ({
      strategy,
      model: selected,
      features: [...settings.features].sort(),
      bin_numeric: !!settings.binNumeric,
      threshold,
      ...form,
    }),
    [strategy, selected, settings.features, settings.binNumeric, threshold, form],
  );

  const payloadKey = JSON.stringify(payload);

  useEffect(() => {
    const id = ++reqId.current;
    setPending(true);
    const timer = window.setTimeout(() => {
      api
        .predict(payload)
        .then((res) => {
          if (reqId.current !== id) return;
          setResult(res);
          setError(null);
          setPending(false);
        })
        .catch((err) => {
          if (reqId.current !== id) return;
          setError(err.message);
          setPending(false);
        });
    }, 260);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey]);

  const applyPreset = (key) => {
    setPreset(key);
    const values = clampForm(presets[key].values, ranges, categories);
    setForm(values);
    toast(`${presets[key].label} loaded`, 'blue');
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

  const strategyLabel = meta.strategies.find((s) => s.id === strategy)?.label || strategy;
  const band = riskBand(result?.probability);
  const curRun = currentRuns[selected];
  const treeLike = ['hist_gb', 'xgboost', 'random_forest', 'decision_tree'].includes(selected);
  const saturationHint = strategy === 'clean_cohort' && treeLike;

  // Plain-language reasoning from the live response.
  const topPos = result?.contributions.filter((c) => c.delta > 0.001).slice(0, 3) || [];
  const topNeg = result?.contributions.filter((c) => c.delta < -0.001).slice(0, 3) || [];
  const p = result?.probability ?? 0;
  const flagCost = (1 - p) * fpCost;
  const skipCost = p * fnCost;
  const breakEven = fnCost + fpCost > 0 ? fpCost / (fnCost + fpCost) : 0.5;

  const apiSample = JSON.stringify(payload, null, 2);
  const curlSample = `curl -X POST http://127.0.0.1:8000/api/predict \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(payload)}'`;

  return (
    <div className="stage">
      <StageHeader
        num="08"
        kicker="Explain & predict"
        title="Turn the model into a decision a person can act on."
        lede="A risk score becomes useful only when someone can see why it was produced and what to do about it. Change a customer’s numbers and watch the probability, the explanation and the recommended action update live — every call scores one raw row through the same pipeline the API would use."
      />

      <Card className="pad predict-topbar">
        <div className="predict-topbar-left">
          <div className="card-kicker">
            <Rocket size={14} /> Scoring model
          </div>
          <div className="pills">
            {models.map((mo) => (
              <HoverPreview
                key={mo.id}
                preview={
                  <div className="cp-card">
                    <div className="cp-title">{mo.name}</div>
                    <div className="cp-row">
                      <span>Family</span>
                      <b>{mo.family}</b>
                    </div>
                    <div className="cp-row">
                      <span>Role</span>
                      <b>{mo.role}</b>
                    </div>
                    <p className="cp-text">{mo.geometry}</p>
                  </div>
                }
              >
                <button
                  type="button"
                  className={cx('pill', selected === mo.id && 'active')}
                  onClick={() => {
                    if (selected === mo.id) return;
                    setPredictModel(sig, mo.id);
                  }}
                >
                  {mo.short}
                  {mo.id === winnerId ? <span className="pill-crown">★</span> : null}
                </button>
              </HoverPreview>
            ))}
          </div>
          <div className="predict-model-line">
            <b>{modelMeta.name}</b> · {modelMeta.family}
            {winnerId === selected ? (
              <Badge tone="teal" dot>
                Arena leader for this setup
              </Badge>
            ) : winnerId ? (
              <span className="muted">
                Arena leader is {models.find((m) => m.id === winnerId)?.short} ·{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setPredictModel(sig, winnerId)}
                >
                  use it
                </button>
              </span>
            ) : (
              <span className="muted">Default model — run the Arena to pick a leader</span>
            )}
          </div>
        </div>
        <div className="predict-topbar-right">
          <div className="predict-flag-set">
            <span className="cost-preset-label">Flag customers above risk</span>
            <div className="threshold-mini">
              <input
                type="range"
                min="0.01"
                max="0.99"
                step="0.01"
                value={threshold}
                aria-label="Flagging threshold"
                onChange={(e) => setThreshold(sig, Number(e.target.value))}
              />
              <b className="mono">{threshold.toFixed(2)}</b>
            </div>
            <button type="button" className="link-btn" onClick={() => navigateTo('threshold')}>
              tune with costs →
            </button>
          </div>
          <div className="predict-cost-chips">
            <span className="cost-chip">miss {int(fnCost) ? `$${int(fnCost)}` : '$0'}</span>
            <span className="cost-chip">offer ${int(fpCost)}</span>
            <span className="cost-chip">break-even {pct(breakEven, 1)}</span>
          </div>
        </div>
      </Card>

      {saturationHint ? (
        <Callout tone="amber" title="Tree models saturate on the clean cohort">
          On this cohort <b>{modelMeta.short}</b> outputs probabilities almost always at 0 or 1, so the gauge jumps
          between “no risk” and “certain churn” and the explanation bars are dominated by one feature. That reflects
          how clean the rules are — but it makes a dull explanation. Switch to <b>LogReg</b> above for graded risk
          scores and richer what-ifs.
        </Callout>
      ) : null}

      <div className="predict-layout">
        <Card className="pad predict-form-card">
          <div className="form-head">
            <div>
              <div className="card-kicker">
                <UserRound size={14} /> One customer, ten raw fields
              </div>
              <div className="form-sub">
                {strategyLabel} ranges · drag a slider, type a value or load a profile
              </div>
            </div>
            <button type="button" className="btn ghost small" onClick={onRandom}>
              <RotateCcw size={13} /> Randomise
            </button>
          </div>

          <div className="preset-row">
            {Object.entries(presets).map(([key, pr]) => (
              <HoverPreview
                key={key}
                preview={
                  <div className="cp-card">
                    <div className="cp-title">{pr.label}</div>
                    <p className="cp-text">{pr.blurb}</p>
                  </div>
                }
              >
                <button
                  type="button"
                  className={cx('preset-card', preset === key && 'active')}
                  onClick={() => applyPreset(key)}
                >
                  {pr.label}
                </button>
              </HoverPreview>
            ))}
          </div>

          <div className="form-grid">
            {NUMERIC_FIELDS.map((f) => {
              const rr = ranges?.[f.col];
              const lo = Math.max(f.min, rr ? Math.ceil(rr.min) : f.min);
              const hi = Math.min(f.max, rr ? Math.floor(rr.max) : f.max);
              const val = Number(form[f.key]);
              return (
                <div className="field" key={f.key}>
                  <div className="field-top">
                    <label htmlFor={`f-${f.key}`} className="field-label">
                      {f.label}
                      <HoverPreview
                        preview={
                          <div className="cp-card">
                            <div className="cp-title">{f.col}</div>
                            <p className="cp-text">{f.hint}</p>
                            <div className="cp-row">
                              <span>Training range</span>
                              <b className="mono">
                                {fixed(rr?.min ?? f.min, 0)} – {fixed(rr?.max ?? f.max, 0)}
                              </b>
                            </div>
                            <div className="cp-row">
                              <span>Typical (median)</span>
                              <b className="mono">{fixed(rr?.median ?? DEFAULTS[f.key], 0)}</b>
                            </div>
                          </div>
                        }
                      >
                        <span className="field-info">
                          <Info size={11} />
                        </span>
                      </HoverPreview>
                    </label>
                    <div className="field-input-wrap">
                      <input
                        id={`f-${f.key}`}
                        className="field-number mono"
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
                      <span className="field-unit">{f.unit}</span>
                    </div>
                  </div>
                  <input
                    className="field-range"
                    type="range"
                    min={lo}
                    max={hi}
                    step={f.step}
                    value={clamp(val, lo, hi)}
                    aria-label={f.label}
                    onChange={(e) => setField(f.key, Number(e.target.value))}
                  />
                  <div className="field-scale mono">
                    <span>{lo}</span>
                    {rr?.median != null ? (
                      <span className="field-median" title="Training median">
                        median {fixed(rr.median, 0)}
                      </span>
                    ) : (
                      <span />
                    )}
                    <span>{hi}</span>
                  </div>
                </div>
              );
            })}

            {CATEGORY_FIELDS.map((f) => {
              const opts = categories?.[f.col] || [];
              return (
                <div className="field field-cat" key={f.key}>
                  <div className="field-top">
                    <label className="field-label" htmlFor={`f-${f.key}`}>
                      {f.label}
                      <HoverPreview
                        preview={
                          <div className="cp-card">
                            <div className="cp-title">{f.col}</div>
                            <p className="cp-text">{f.hint}</p>
                          </div>
                        }
                      >
                        <span className="field-info">
                          <Info size={11} />
                        </span>
                      </HoverPreview>
                    </label>
                  </div>
                  <div className="cat-options">
                    {opts.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className={cx('cat-pill', form[f.key] === opt && 'active')}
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
        </Card>

        <div className="stack predict-result-stack">
          <Card spotlight className={cx('pad predict-result-card', `tone-${band.tone}`)}>
            <div className="result-head">
              <div>
                <div className="card-kicker">
                  <Gauge size={14} /> Predicted churn risk
                </div>
                <div className="result-prob-line">
                  <span className={cx('result-prob mono', `txt-${band.tone}`)}>
                    {result ? pct(result.probability, 1) : '—'}
                  </span>
                  <Badge tone={band.tone} dot>
                    {result ? band.label : 'scoring…'}
                  </Badge>
                  {pending ? (
                    <span className="result-pending">
                      <Spinner size={13} /> updating
                    </span>
                  ) : null}
                </div>
              </div>
              <div className={cx('flag-badge', result?.flagged ? 'flagged' : 'clear')}>
                {result ? (
                  result.flagged ? (
                    <>
                      <Siren size={15} /> Flagged · {pct(result.probability, 1)} ≥ {result.threshold.toFixed(2)}
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={15} /> Not flagged · {pct(result.probability, 1)} &lt;{' '}
                      {result.threshold.toFixed(2)}
                    </>
                  )
                ) : (
                  'Scoring…'
                )}
              </div>
            </div>

            {error ? <ErrorNote error={error} onRetry={onRandom} title="Prediction failed" /> : null}

            <div className="gauge-wrap">
              <GaugeArc probability={result?.probability ?? 0} threshold={threshold} tone={band.tone} />
              <div className="gauge-caption">
                <span>
                  <i className="gauge-tick-key" /> flag threshold {threshold.toFixed(2)}
                </span>
                <span>
                  typical customer{' '}
                  <b className="mono">{result ? pct(result.baselineProbability ?? 0, 1) : '—'}</b>
                </span>
              </div>
            </div>

            {result ? (
              <>
                <div className="result-split">
                  <div className={cx('result-side', result.flagged ? 'on' : '')}>
                    <span className="result-side-tag">
                      <Siren size={12} /> If you flag
                    </span>
                    <b className="mono">{`$${Math.round(flagCost).toLocaleString()}`}</b>
                    <small>
                      expected waste = (1 − {pct(p, 0)}) × ${int(fpCost)} offer
                    </small>
                  </div>
                  <div className={cx('result-side', !result.flagged ? 'on' : '')}>
                    <span className="result-side-tag">
                      <TriangleAlert size={12} /> If you skip
                    </span>
                    <b className="mono">{`$${Math.round(skipCost).toLocaleString()}`}</b>
                    <small>
                      expected loss = {pct(p, 0)} × ${int(fnCost)} lifetime value
                    </small>
                  </div>
                </div>
                <p className="result-reason">
                  {result.flagged ? (
                    <>
                      <b>Why flagged:</b> the score {pct(p, 1)} clears your {threshold.toFixed(2)} cut-off.{' '}
                      {topPos.length
                        ? `The biggest risk drivers versus a typical customer are ${topPos.map((c) => `${c.feature} (${pp(c.delta, 1)})`).join(', ')}.`
                        : 'No single feature stands out above a typical customer; the score is close to the baseline.'}
                    </>
                  ) : (
                    <>
                      <b>Why not flagged:</b> the score {pct(p, 1)} stays below your {threshold.toFixed(2)} cut-off.{' '}
                      {topNeg.length
                        ? `Protective factors versus a typical customer include ${topNeg.map((c) => `${c.feature} (${pp(c.delta, 1)})`).join(', ')}.`
                        : topPos.length
                          ? `Risk is pulled up mainly by ${topPos.map((c) => `${c.feature} (${pp(c.delta, 1)})`).join(', ')}, but not past the cut-off.`
                          : 'The customer looks much like the typical profile.'}
                    </>
                  )}
                </p>
              </>
            ) : (
              <p className="result-reason muted">Scoring this customer through the saved pipeline…</p>
            )}
          </Card>

          <Card className="pad playbook-card">
            <div className="card-kicker">
              <Sparkles size={14} /> Recommended action
            </div>
            {result ? (
              <div className="playbook-body">
                <div className={cx('playbook-tier', `tone-${band.tone}`)}>
                  {result.flagged
                    ? band.key === 'high'
                      ? 'Priority outreach — high risk and above threshold'
                      : 'Retention offer — above threshold'
                    : band.key === 'elevated'
                      ? 'Watchlist — elevated risk, below threshold'
                      : 'No action — monitor as usual'}
                </div>
                <ul className="playbook-list">
                  {result.flagged ? (
                    <>
                      <li>
                        <b>Act within 48 hours.</b> Contact the customer with a retention offer sized to their value
                        (${int(fnCost)} at risk if they leave).
                      </li>
                      <li>
                        <b>Use the drivers.</b>{' '}
                        {topPos.length
                          ? `Lead with ${topPos[0].feature.toLowerCase()}: it adds ${pp(topPos[0].delta, 1)} risk versus a typical customer.`
                          : 'Lead with a general loyalty check-in — no single driver dominates.'}
                      </li>
                      <li>
                        <b>Accept some waste.</b> At your costs, flagging has an expected cost of{' '}
                        {`$${Math.round(flagCost).toLocaleString()}`} vs {`$${Math.round(skipCost).toLocaleString()}`} for
                        skipping; the threshold {threshold.toFixed(2)} already encodes that trade-off.
                      </li>
                      {topNeg.length ? (
                        <li>
                          <b>Leverage the positives.</b> {topNeg[0].feature} is keeping risk{' '}
                          {pp(Math.abs(topNeg[0].delta), 1)} below a typical profile — reference it in the offer.
                        </li>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <li>
                        <b>No retention spend.</b> At {pct(p, 1)} risk the expected loss from skipping (
                        {`$${Math.round(skipCost).toLocaleString()}`}) is below the expected cost of a wasted offer (
                        {`$${Math.round(flagCost).toLocaleString()}`}) at your current costs.
                      </li>
                      <li>
                        <b>Keep monitoring.</b> This customer is {pct(Math.abs(p - threshold), 1)} away from the{' '}
                        {threshold.toFixed(2)} cut-off. Re-score after the next support call, payment or usage change.
                      </li>
                      {band.key === 'elevated' ? (
                        <li>
                          <b>Soft touch.</b> Elevated risk without an offer: a check-in email or usage tip is cheap
                          insurance and does not burn a discount.
                        </li>
                      ) : null}
                    </>
                  )}
                  <li>
                    <b>Never treat the explanation as causal.</b> It is a model sensitivity around this customer’s
                    profile. For a real intervention, test it in an A/B experiment.
                  </li>
                </ul>
              </div>
            ) : (
              <p className="body-text muted">Waiting for the score…</p>
            )}
          </Card>
        </div>
      </div>

      <SectionTitle
        sub={`Each bar compares this customer with the “typical customer” for the ${strategyLabel} training pool (median for numbers, most common category for text). Replace one column, re-score, and take the difference.`}
      >
        Why this score? — what-if contributions
      </SectionTitle>
      <div className="grid predict-explain-grid gap-md">
        <Card className="pad">
          <div className="explain-head">
            <div>
              <div className="card-kicker">
                <TrendingUp size={14} /> Contribution bars
              </div>
              <div className="chart-sub">
                Bars right of centre push risk up versus a typical customer; bars left pull risk down. Hover any row
                for the before → after values.
              </div>
            </div>
            {result ? (
              <span
                className="explain-gap"
                title={`Shifts are one-at-a-time. Sum of shifts = ${pp(
                  result.contributions.reduce((acc, c) => acc + c.delta, 0),
                  1,
                )}; full change from the typical customer = ${pp(
                  result.probability - (result.baselineProbability ?? 0),
                  1,
                )}. The difference is interaction between features, not a rounding error.`}
              >
                <Badge tone={band.tone}>
                  additivity gap{' '}
                  {Math.abs(
                    (result.contributions.reduce((acc, c) => acc + c.delta, 0) +
                      result.baselineProbability -
                      result.probability) *
                      100,
                  ).toFixed(1)}{' '}
                  pp
                </Badge>
              </span>
            ) : null}
          </div>
          {result ? (
            <DivergingBars contributions={result.contributions} />
          ) : (
            <div className="empty-inline">Waiting for the first score…</div>
          )}
          <p className="table-note">
            The sum of one-at-a-time shifts does not have to equal the exact gap from the typical customer — features
            interact, so when all of them change together the effects are not additive. The last bar of the explanation
            is always the model: correct <i>ranking</i> first, then use this panel to start a conversation, not to close
            one. <Term id="calibration">Calibration</Term> decides whether the percentage itself can be taken literally.
          </p>
        </Card>

        <div className="stack">
          <Card className="pad">
            <div className="card-kicker">
              <Users size={14} /> Model card for this score
            </div>
            <div className="model-card-grid">
              <div>
                <span>Model</span>
                <b>{result?.model?.name || modelMeta.name}</b>
              </div>
              <div>
                <span>Dataset</span>
                <b>{strategyLabel}</b>
              </div>
              <div>
                <span>Features</span>
                <b className="mono">
                  raw 10{settings.features.length ? ` + ${settings.features.length} ratio${settings.features.length === 1 ? '' : 's'}` : ''}
                  {settings.binNumeric ? ' + bins' : ''}
                </b>
              </div>
              <div>
                <span>Threshold used</span>
                <b className="mono">{result ? result.threshold.toFixed(2) : threshold.toFixed(2)}</b>
              </div>
              <div>
                <span>Artifact / latency</span>
                <b className="mono">
                  {curRun ? `${curRun.artifactKB >= 1024 ? `${(curRun.artifactKB / 1024).toFixed(2)} MB` : `${curRun.artifactKB} KB`} · ${curRun.latencyMs} ms` : 'run Arena for details'}
                </b>
              </div>
              <div>
                <span>Typical customer score</span>
                <b className="mono">{result ? pct(result.baselineProbability ?? 0, 1) : '—'}</b>
              </div>
            </div>
            <p className="table-note">
              The model was fitted on the training split only; the percentage above comes from scoring this raw row
              through the saved pipeline at request time — the same code path a production endpoint uses.
            </p>
          </Card>

          <ManualCard
            meta={meta}
            strategyLabel={strategyLabel}
            selected={modelMeta}
            form={form}
            settings={settings}
            threshold={threshold}
            presetLabel={preset ? presets[preset].label : null}
            payload={apiSample}
            curl={curlSample}
          />
        </div>
      </div>

      <Callout tone="teal" title="From notebook to endpoint">
        An explanation is only useful if it changes an action. Here the action playbook is built from the probability
        compared with <i>your</i> threshold and <i>your</i> cost of mistakes. A high score that is below a
        cost-minimising threshold needs no offer; a moderate score above a low threshold does. The model scores; the
        decision layer decides.
      </Callout>

      <Checkpoint
        id="predict"
        question="The explanation panel says “Support Calls raises this customer’s risk by +22 pp”. What is the most honest interpretation?"
        options={[
          'If we could convince this customer to make fewer support calls, their churn risk would fall by 22 percentage points.',
          'It is a what-if comparison: replacing this customer’s Support Calls with a typical customer’s value, all else unchanged, would lower the model’s score by about 22 pp. It is a model sensitivity, not proof of cause and effect.',
          'Support calls are the only reason this customer might churn.',
          'The model is 22% more accurate for this customer than for a typical one.',
        ]}
        correct={1}
        explanation="Occlusion-style contributions re-score the model with one feature swapped to a reference value. They reveal what the model keys on for this profile, not what happens if you intervene in the real world. Changing support calls may itself be caused by whatever is making the customer unhappy — confounding. Use explanations to guide hypotheses, then test interventions with experiments."
        wrongHint="The number comes from changing a column in the model’s input, not from changing the customer’s life. What can and cannot a model sensitivity tell you?"
      />

      <PageNav current="predict" />
    </div>
  );
}

function ManualCard({ meta, strategyLabel, selected, form, settings, threshold, presetLabel, payload, curl }) {
  return (
    <Card className="pad">
      <div className="card-kicker">
        <Braces size={14} /> Reproduce this score yourself
      </div>
      <p className="body-text">
        Prefer to see it yourself? Every call to <code>POST /api/predict</code> takes the ten raw customer fields in{' '}
        <code>snake_case</code> along with the lab’s dataset settings. Current model: <b>{selected.name}</b> ·{' '}
        {strategyLabel}
        {presetLabel ? ` · profile: ${presetLabel}` : ''} · threshold {threshold.toFixed(2)}.
      </p>
      <Disclosure label="Request JSON" hint="POST /api/predict" defaultOpen>
        <div className="code-wrap">
          <CopyButton text={payload} label="Copy JSON" className="code-copy" />
          <pre className="code-block">
            <code>{payload}</code>
          </pre>
        </div>
      </Disclosure>
      <Disclosure label="cURL command" hint="run from any terminal">
        <div className="code-wrap">
          <CopyButton text={curl} label="Copy curl" className="code-copy" />
          <pre className="code-block">
            <code>{curl}</code>
          </pre>
        </div>
      </Disclosure>
      <p className="table-note">
        Fields are validated server-side (e.g. Age 18–65, Support Calls 0–10) so nonsense rows are rejected instead of
        silently scored. Feature ratios and bins are derived inside the pipeline from these raw fields — you never have
        to pre-compute them for the API.
      </p>
    </Card>
  );
}
