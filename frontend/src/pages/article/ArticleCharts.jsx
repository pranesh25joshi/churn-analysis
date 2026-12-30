import { Cell, LabelList } from 'recharts';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  COLORS,
  AXIS,
  GRID,
} from '../../components/charts.jsx';
import { clamp, cx, fixed, int, pct, pp } from '../../lib/format.js';

export const MODEL_TONE = {
  logreg: COLORS.blue,
  gaussian_nb: COLORS.rose,
  decision_tree: COLORS.violet,
  random_forest: COLORS.amber,
  hist_gb: COLORS.teal,
  xgboost: '#0B4423',
};

export function ArtSkeleton({ lines = 3, block = false, height, className }) {
  if (block || height) {
    return (
      <div className={cx('art-skel-block', className)} style={height ? { height } : undefined} role="status" aria-live="polite">
        <span className="site-shimmer" aria-hidden="true" />
        <span className="art-sr-only">Loading live numbers…</span>
      </div>
    );
  }
  return (
    <div className={cx('art-skel-lines', className)} role="status" aria-live="polite">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className={cx('site-shimmer', i === lines - 1 && 'short')} aria-hidden="true" />
      ))}
      <span className="art-sr-only">Loading live numbers…</span>
    </div>
  );
}

export function ArtError({ label = 'live value', message }) {
  return (
    <p className="art-error" role="alert">
      Could not load {label}: {message || 'request failed'}
    </p>
  );
}

/* ---------------------------------------------------------------------------
 * LogReg feature experiments — custom CSS bars (mean ± std, delta vs raw)
 * ------------------------------------------------------------------------- */
const FEATURE_ROWS = [
  { key: 'raw', title: 'Raw features', sub: '10 raw columns · no ratios · no bins', tone: 'slate' },
  { key: 'ratios', title: '+ 3 ratios', sub: 'spend ÷ tenure · calls ÷ tenure · delay ÷ usage', tone: 'blue' },
  { key: 'binsRaw', title: 'Raw + threshold bins', sub: '6 numeric columns → 10 quantile bins, one-hot', tone: 'amber' },
  { key: 'binsRatios', title: 'Ratios + threshold bins', sub: 'the combination that finally bent the line', tone: 'teal' },
];

export function FeatureRunsChart({ runs, only }) {
  const base = runs?.raw?.metrics?.roc_auc?.mean;
  const rows = only ? FEATURE_ROWS.filter((r) => only.includes(r.key)) : FEATURE_ROWS;
  const loadingAny = rows.some((r) => !runs?.[r.key]);
  return (
    <div className="art-feat-chart">
      {rows.map((row) => {
        const run = runs?.[row.key];
        if (!run) {
          return (
            <div className="art-feat-row" key={row.key}>
              <div className="art-feat-label">
                <b>{row.title}</b>
                <small>{row.sub}</small>
              </div>
              <div className="art-feat-track">
                <span className="site-shimmer art-feat-shimmer" aria-hidden="true" />
              </div>
              <div className="art-feat-nums mono">
                <span className="site-shimmer art-feat-shimmer short" aria-hidden="true" />
              </div>
            </div>
          );
        }
        const auc = run.metrics.roc_auc;
        const delta = base != null ? auc.mean - base : null;
        const width = clamp(((auc.mean - 0.85) / 0.15) * 100, 3, 100);
        return (
          <div className={cx('art-feat-row', `tone-${row.tone}`)} key={row.key}>
            <div className="art-feat-label">
              <b>{row.title}</b>
              <small>{row.sub}</small>
            </div>
            <div
              className="art-feat-track"
              title={`5-fold CV ROC-AUC ${fixed(auc.mean, 4)} ± ${fixed(auc.std, 4)} · F1 ${pct(run.metrics.f1.mean, 1)}`}
            >
              <span className="art-feat-fill" style={{ width: `${width}%` }} />
            </div>
            <div className="art-feat-nums mono">
              <b>{fixed(auc.mean, 4)}</b>
              <span>± {fixed(auc.std, 4)}</span>
              <small className={cx(delta != null && delta > 0.00005 && 'is-up')}>
                {delta == null ? 'baseline' : Math.abs(delta) < 0.00005 ? 'baseline' : `${delta > 0 ? '+' : '−'}${fixed(Math.abs(delta), 4)}`}
              </small>
            </div>
          </div>
        );
      })}
      <div className="art-feat-axis mono" aria-hidden="true">
        <span>0.85</span>
        <span>0.90</span>
        <span>0.95</span>
        <span>1.00 · ROC-AUC</span>
      </div>
      {loadingAny ? <p className="art-chart-note">Fetching the remaining LogReg runs from the backend…</p> : null}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Contract Length grouped bars (train vs test churn rate, shares in tooltip)
 * ------------------------------------------------------------------------- */
function DriftTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">Contract Length · {label}</div>
      {payload.map((p) => {
        const isTrain = p.dataKey === 'train';
        return (
          <div className="chart-tip-row" key={p.dataKey}>
            <span className="tip-dot" style={{ background: p.color || p.fill }} />
            <span className="tip-name">{p.name}</span>
            <span className="tip-val">
              {pct(p.value, 1)} churn · {pct(isTrain ? row.trainShare : row.testShare, 1)} of file
            </span>
          </div>
        );
      })}
      <div className="chart-tip-foot">
        {int(row.trainCount)} train rows · {int(row.testCount)} test rows
      </div>
    </div>
  );
}

export function ContractDriftChart({ eda }) {
  if (!eda) return <ArtSkeleton block height={250} />;
  const entry = eda.categorical?.find((c) => c.feature === 'Contract Length');
  if (!entry) return <ArtError label="the Contract Length breakdown" />;
  const data = entry.rows.map((r) => ({
    label: r.value,
    train: r.trainRate,
    test: r.testRate,
    trainShare: r.trainShare,
    testShare: r.testShare,
    trainCount: r.trainCount,
    testCount: r.testCount,
  }));
  return (
    <div className="art-chart">
      <div className="art-chart-legend" aria-hidden="true">
        <span>
          <i className="art-key is-teal" /> Train file churn rate
        </span>
        <span>
          <i className="art-key is-amber" /> Test file churn rate
        </span>
      </div>
      <div style={{ width: '100%', height: 250 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="label" {...AXIS} tick={{ fill: COLORS.axis, fontSize: 11.5 }} />
            <YAxis {...AXIS} width={46} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => pct(v, 0)} />
            <Tooltip content={<DriftTip />} cursor={{ fill: 'rgba(0,59,27,0.05)' }} />
            <Bar dataKey="train" name="Train file" fill={COLORS.teal} radius={[5, 5, 0, 0]} maxBarSize={40} animationDuration={450} />
            <Bar dataKey="test" name="Test file" fill={COLORS.amber} radius={[5, 5, 0, 0]} maxBarSize={40} animationDuration={450} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * EDA rules table (train rule vs test reality)
 * --------------------------------------------------------------------------- */
export function RulesTable({ rules }) {
  if (!rules) return <ArtSkeleton lines={6} />;
  return (
    <div className="art-table-wrap">
      <table className="art-table art-rules-table">
        <thead>
          <tr>
            <th scope="col">Rule the training file taught</th>
            <th scope="col" className="num">Train rows</th>
            <th scope="col" className="num">Train churn</th>
            <th scope="col" className="num">Test rows</th>
            <th scope="col" className="num">Test churn</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.rule}>
              <th scope="row">{r.rule}</th>
              <td className="num mono">{int(r.train.n)}</td>
              <td className="num mono">
                <span className="art-rate">
                  <i style={{ width: `${clamp(r.train.rate, 0, 1) * 100}%` }} />
                </span>
                {pct(r.train.rate, 1)}
              </td>
              <td className="num mono">{int(r.test.n)}</td>
              <td className="num mono">
                <span className="art-rate is-amber">
                  <i style={{ width: `${clamp(r.test.rate, 0, 1) * 100}%` }} />
                </span>
                {pct(r.test.rate, 1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Model race bar chart + custom tooltip
 * --------------------------------------------------------------------------- */
function RaceTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">
        {row.name} · {row.role}
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: row.color }} />
        <span className="tip-name">CV ROC-AUC</span>
        <span className="tip-val">
          {fixed(row.auc, 4)} ± {fixed(row.std, 4)}
        </span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-name">F1 · recall · precision</span>
        <span className="tip-val">
          {pct(row.f1, 1)} · {pct(row.recall, 1)} · {pct(row.precision, 1)}
        </span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-name">Latency · artifact</span>
        <span className="tip-val">
          {row.latencyMs.toFixed(1)} ms · {row.artifactKB >= 1024 ? `${(row.artifactKB / 1024).toFixed(1)} MB` : `${row.artifactKB.toFixed(1)} KB`}
        </span>
      </div>
      <div className="chart-tip-foot">Train − CV AUC gap {fixed(row.gap, 4)}</div>
    </div>
  );
}

export function ModelRaceChart({ models }) {
  const rows = (models || []).map((run) => ({
    id: run.model.id,
    short: run.model.short,
    name: run.model.name,
    role: run.model.role,
    auc: run.metrics.roc_auc.mean,
    std: run.metrics.roc_auc.std,
    f1: run.metrics.f1.mean,
    recall: run.metrics.recall.mean,
    precision: run.metrics.precision.mean,
    latencyMs: run.latencyMs,
    artifactKB: run.artifactKB,
    gap: run.overfitGap,
    color: MODEL_TONE[run.model.id] || COLORS.slate,
  }));
  if (!rows.length) return <ArtSkeleton block height={280} />;
  return (
    <div className="art-chart">
      <div style={{ width: '100%', height: Math.max(220, rows.length * 42 + 46) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 64, left: 4, bottom: 20 }}>
            <CartesianGrid {...GRID} vertical horizontal={false} />
            <XAxis
              type="number"
              domain={[0.85, 1]}
              ticks={[0.85, 0.9, 0.95, 1]}
              {...AXIS}
              tickFormatter={(v) => fixed(v, 2)}
              label={{ value: '5-fold CV ROC-AUC (axis starts at 0.85)', position: 'insideBottom', offset: -12, fill: COLORS.axis, fontSize: 11 }}
            />
            <YAxis
              type="category"
              dataKey="short"
              width={92}
              {...AXIS}
              tick={{ fill: COLORS.axis, fontSize: 11.5 }}
            />
            <Tooltip content={<RaceTip />} cursor={{ fill: 'rgba(0,59,27,0.05)' }} />
            <Bar dataKey="auc" name="CV ROC-AUC" radius={[0, 6, 6, 0]} maxBarSize={22} animationDuration={450} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell key={r.id} fill={r.color} />
              ))}
              <LabelList
                dataKey="auc"
                position="right"
                formatter={(v) => fixed(v, 4)}
                style={{ fill: '#404941', fontFamily: 'var(--font-mono)', fontSize: 11 }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Clean cohort vs original split — paired metric bars
 * --------------------------------------------------------------------------- */
const SPLIT_METRICS = [
  { key: 'roc_auc', label: 'ROC-AUC', fmt: (v) => fixed(v, 4) },
  { key: 'f1', label: 'F1', fmt: (v) => pct(v, 1) },
  { key: 'precision', label: 'Precision', fmt: (v) => pct(v, 1) },
  { key: 'recall', label: 'Recall', fmt: (v) => pct(v, 1) },
  { key: 'accuracy', label: 'Accuracy', fmt: (v) => pct(v, 1) },
];

function SplitTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">{row.label}</div>
      {payload.map((p) => (
        <div className="chart-tip-row" key={p.dataKey}>
          <span className="tip-dot" style={{ background: p.color || p.fill }} />
          <span className="tip-name">{p.name}</span>
          <span className="tip-val">{row.fmt(p.value)}</span>
        </div>
      ))}
      <div className="chart-tip-foot">{row.note}</div>
    </div>
  );
}

export function PairedSplitChart({ clean, orig }) {
  if (!clean || !orig) return <ArtSkeleton block height={270} />;
  const c = clean.metricsAt05;
  const o = orig.metricsAt05;
  const data = SPLIT_METRICS.map((m) => ({
    label: m.label,
    fmt: m.fmt,
    clean: c[m.key],
    original: o[m.key],
    note: `Clean holdout ${int(clean.holdout.rows)} rows · original test file ${int(orig.holdout.rows)} rows`,
  }));
  return (
    <div className="art-chart">
      <div className="art-chart-legend" aria-hidden="true">
        <span>
          <i className="art-key is-teal" /> Clean cohort holdout
        </span>
        <span>
          <i className="art-key is-rose" /> Original split test file
        </span>
      </div>
      <div style={{ width: '100%', height: 270 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="label" {...AXIS} tick={{ fill: COLORS.axis, fontSize: 11.5 }} />
            <YAxis {...AXIS} width={46} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => pct(v, 0)} />
            <Tooltip content={<SplitTip />} cursor={{ fill: 'rgba(0,59,27,0.05)' }} />
            <Bar dataKey="clean" name="Clean cohort" fill={COLORS.teal} radius={[5, 5, 0, 0]} maxBarSize={38} isAnimationActive={false} />
            <Bar dataKey="original" name="Original split" fill={COLORS.rose} radius={[5, 5, 0, 0]} maxBarSize={38} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Calibration curve (clean LogReg, no bins)
 * --------------------------------------------------------------------------- */
function CalTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">
        Decile {row.decile} · {int(row.count)} customers
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.rose }} />
        <span className="tip-name">Predicted risk</span>
        <span className="tip-val">{pct(row.meanPred, 1)}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.teal }} />
        <span className="tip-name">Actual churn rate</span>
        <span className="tip-val">{pct(row.actual, 1)}</span>
      </div>
      <div className="chart-tip-foot">Dashed diagonal = perfect calibration</div>
    </div>
  );
}

export function CalibrationChart({ calibration }) {
  if (!calibration) return <ArtSkeleton block height={270} />;
  const data = calibration.map((c) => ({
    decile: c.decile,
    count: c.count,
    meanPred: c.meanPred,
    actual: c.actualRate,
    ideal: c.meanPred,
  }));
  return (
    <div className="art-chart">
      <div className="art-chart-legend" aria-hidden="true">
        <span>
          <i className="art-key is-teal" /> Actual churn rate per decile
        </span>
        <span>
          <i className="art-key is-slate" /> Perfect calibration
        </span>
      </div>
      <div style={{ width: '100%', height: 270 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 10, right: 16, left: -4, bottom: 8 }}>
            <CartesianGrid {...GRID} />
            <XAxis
              dataKey="meanPred"
              type="number"
              domain={[0, 1]}
              ticks={[0, 0.25, 0.5, 0.75, 1]}
              {...AXIS}
              tickFormatter={(v) => pct(v, 0)}
              label={{ value: 'mean predicted risk', position: 'insideBottom', offset: -6, fill: COLORS.axis, fontSize: 11 }}
            />
            <YAxis {...AXIS} width={46} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => pct(v, 0)} />
            <Tooltip content={<CalTip />} cursor={{ stroke: 'rgba(0,59,27,0.18)', strokeDasharray: '4 4' }} />
            <Line
              type="linear"
              dataKey="ideal"
              name="Perfect calibration"
              stroke={COLORS.slate}
              strokeWidth={1.6}
              strokeDasharray="5 5"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="actual"
              name="Actual churn rate"
              stroke={COLORS.teal}
              strokeWidth={2.6}
              dot={{ r: 3.2, strokeWidth: 1.6, fill: '#fff', stroke: COLORS.teal }}
              activeDot={{ r: 5.5, stroke: '#fff', strokeWidth: 2, fill: COLORS.teal }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Expected-cost curve for the article (clean LogReg, no bins)
 * --------------------------------------------------------------------------- */
function ArticleCostTip({ active, payload, fnCost, fpCost }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">Threshold {Number(row.t).toFixed(2)}</div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.rose }} />
        <span className="tip-name">Expected cost</span>
        <span className="tip-val">${int(Math.round(row.cost))}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.amber }} />
        <span className="tip-name">Missed churners · {int(row.fn)}</span>
        <span className="tip-val">${int(Math.round(row.fn * fnCost))}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.blue }} />
        <span className="tip-name">False alarms · {int(row.fp)}</span>
        <span className="tip-val">${int(Math.round(row.fp * fpCost))}</span>
      </div>
      <div className="chart-tip-foot">
        Recall {pct(row.recall, 1)} · precision {pct(row.precision, 1)} · {int(row.flagged)} flagged
      </div>
    </div>
  );
}

export function ArticleCostCurve({ evaluation, fnCost, fpCost }) {
  if (!evaluation) return <ArtSkeleton block height={280} />;
  const costed = evaluation.thresholdSweep.map((row) => ({ ...row, cost: row.fn * fnCost + row.fp * fpCost }));
  const optimal = costed.reduce((best, row) => (row.cost < best.cost ? row : best), costed[0]);
  return (
    <div className="art-chart">
      <div className="art-chart-legend" aria-hidden="true">
        <span>
          <i className="art-key is-rose" /> Expected cost across the holdout
        </span>
        <span>
          <i className="art-key is-teal" /> Min cost at {optimal.t.toFixed(2)}
        </span>
        <span>
          <i className="art-key is-slate" /> 0.50 default
        </span>
      </div>
      <div style={{ width: '100%', height: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={costed} margin={{ top: 14, right: 20, left: 6, bottom: 14 }}>
            <CartesianGrid {...GRID} />
            <XAxis
              dataKey="t"
              {...AXIS}
              ticks={[0.1, 0.3, 0.5, 0.7, 0.9]}
              tickFormatter={(v) => Number(v).toFixed(1)}
              label={{ value: 'decision threshold', position: 'insideBottom', offset: -8, fill: COLORS.axis, fontSize: 11 }}
            />
            <YAxis {...AXIS} width={64} tickFormatter={(v) => (v >= 10000 ? `$${(v / 1000).toFixed(0)}k` : `$${v}`)} />
            <Tooltip content={<ArticleCostTip fnCost={fnCost} fpCost={fpCost} />} cursor={{ stroke: 'rgba(0,59,27,0.18)', strokeDasharray: '4 4' }} />
            <ReferenceLine x={0.5} stroke={COLORS.slate} strokeDasharray="5 4" strokeWidth={1.4} />
            <ReferenceLine
              x={optimal.t}
              stroke={COLORS.teal}
              strokeDasharray="3 3"
              strokeWidth={1.6}
              label={{ value: 'min cost', position: 'insideTopRight', fill: COLORS.teal, fontSize: 10.5 }}
            />
            <Line
              type="monotone"
              dataKey="cost"
              name="Expected cost"
              stroke={COLORS.rose}
              strokeWidth={2.8}
              dot={false}
              activeDot={{ r: 5.5, fill: COLORS.rose, stroke: '#fff', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Calibration decile table (used for the original-split miscalibration)
 * --------------------------------------------------------------------------- */
export function DecileTable({ evaluation }) {
  if (!evaluation) return <ArtSkeleton lines={7} />;
  return (
    <div className="art-table-wrap">
      <table className="art-table art-decile-table">
        <thead>
          <tr>
            <th scope="col">Predicted-risk decile</th>
            <th scope="col" className="num">Rows</th>
            <th scope="col" className="num">Mean predicted</th>
            <th scope="col" className="num">Actual churn</th>
            <th scope="col" className="num">Gap</th>
          </tr>
        </thead>
        <tbody>
          {evaluation.calibration.map((c) => {
            const gap = c.actualRate - c.meanPred;
            return (
              <tr key={c.decile}>
                <th scope="row" className="mono">
                  #{c.decile}
                </th>
                <td className="num mono">{int(c.count)}</td>
                <td className="num mono">{pct(c.meanPred, 1)}</td>
                <td className="num mono">{pct(c.actualRate, 1)}</td>
                <td className={cx('num mono', Math.abs(gap) > 0.12 ? 'txt-rose' : Math.abs(gap) > 0.04 ? 'txt-amber' : 'txt-teal')}>
                  {pp(gap, 1)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
