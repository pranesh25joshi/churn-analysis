import { useId, useMemo, useState } from 'react';
import { BarChart3, Info } from 'lucide-react';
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
  ChartTip,
  AXIS,
  GRID,
  COLORS,
} from './charts.jsx';
import { cx, int, pct } from '../lib/format.js';

export const NUMERIC_EDA = [
  'Support Calls',
  'Payment Delay',
  'Age',
  'Tenure',
  'Usage Frequency',
  'Total Spend',
  'Last Interaction',
];

export const CATEGORICAL_EDA = ['Contract Length', 'Subscription Type', 'Gender'];

const Y_TICKS = [0, 0.25, 0.5, 0.75, 1];

function numericData(entry) {
  return entry.labels.map((label, i) => ({
    label,
    train: entry.train[i]?.rate ?? 0,
    test: entry.test[i]?.rate ?? 0,
    trainN: entry.train[i]?.count ?? 0,
    testN: entry.test[i]?.count ?? 0,
  }));
}

function categoricalData(entry) {
  return entry.rows.map((r) => ({
    label: r.value,
    train: r.trainRate,
    test: r.testRate,
    trainShare: r.trainShare,
    testShare: r.testShare,
    trainN: r.trainCount,
    testN: r.testCount,
  }));
}

function ShapeTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">{label}</div>
      {payload.map((p) => {
        const isTrain = p.dataKey === 'train';
        const n = isTrain ? row.trainN : row.testN;
        const share = isTrain ? row.trainShare : row.testShare;
        return (
          <div className="chart-tip-row" key={p.dataKey}>
            <span className="tip-dot" style={{ background: p.color || p.stroke || p.fill }} />
            <span className="tip-name">{p.name}</span>
            <span className="tip-val">
              {pct(p.value, 1)}
              {n != null ? ` · ${int(n)} rows` : ''}
              {share != null ? ` · ${pct(share, 1)} share` : ''}
            </span>
          </div>
        );
      })}
      <div className="chart-tip-foot">Churn rate inside each bucket of the raw column</div>
    </div>
  );
}

function insightFor(feature, isNumeric, data) {
  if (!data.length) return '';
  if (isNumeric) {
    const hiTrain = data.reduce((a, b) => (b.train > a.train ? b : a), data[0]);
    const loTrain = data.reduce((a, b) => (b.train < a.train ? b : a), data[0]);
    const hiTest = data.reduce((a, b) => (b.test > a.test ? b : a), data[0]);
    const trainAvg = data.reduce((a, b) => a + b.train, 0) / data.length;
    return (
      <>
        Train churn swings from <b>{pct(loTrain.train)}</b> at <b>{loTrain.label}</b> up to{' '}
        <b>{pct(hiTrain.train)}</b> at <b>{hiTrain.label}</b> (bucket average {pct(trainAvg)}). The test file
        peaks at <b>{pct(hiTest.test)}</b> ({hiTest.label}). If the jump is a cliff rather than a slope, a
        straight-line model cannot trace it without help.
      </>
    );
  }
  const hiTrain = data.reduce((a, b) => (b.train > a.train ? b : a), data[0]);
  const hiTest = data.reduce((a, b) => (b.test > a.test ? b : a), data[0]);
  const minShare = data.reduce((a, b) => (b.trainShare < a.trainShare ? b : a), data[0]);
  const maxShare = data.reduce((a, b) => (b.testShare > a.testShare ? b : a), data[0]);
  return (
    <>
      In train, <b>{hiTrain.label}</b> has the highest churn rate (<b>{pct(hiTrain.train)}</b>); in test it is{' '}
      <b>{hiTest.label}</b> (<b>{pct(hiTest.test)}</b>). The category sized <b>{pct(minShare.trainShare)}</b> in
      train is <b>{pct(maxShare.testShare)}</b> of the test file — the composition itself moved.
    </>
  );
}

/* Chart-only component: works for any /api/eda feature. */
export function FeatureShapeChart({ eda, feature, height = 260 }) {
  const numericEntry = eda?.numeric?.find((n) => n.feature === feature);
  const categoricalEntry = eda?.categorical?.find((n) => n.feature === feature);
  const isNumeric = !!numericEntry;
  const data = useMemo(() => {
    if (numericEntry) return numericData(numericEntry);
    if (categoricalEntry) return categoricalData(categoricalEntry);
    return [];
  }, [numericEntry, categoricalEntry]);

  if (!eda) {
    return (
      <div className="lab-skel lab-skel-chart" style={{ height }} role="status" aria-live="polite">
        <span className="site-shimmer" aria-hidden="true" />
        <span className="lab-sr-only">Reading the EDA curves…</span>
      </div>
    );
  }
  if (!data.length) return <p className="lab-muted">No EDA curve for {feature}.</p>;

  return (
    <div className="shape-chart" style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        {isNumeric ? (
          <LineChart data={data} margin={{ top: 10, right: 16, left: -6, bottom: 4 }}>
            <CartesianGrid {...GRID} />
            <XAxis
              dataKey="label"
              {...AXIS}
              interval={0}
              tick={{ fill: COLORS.axis, fontSize: 10.5 }}
              angle={data.length > 7 && feature !== 'Support Calls' ? -28 : 0}
              textAnchor={data.length > 7 && feature !== 'Support Calls' ? 'end' : 'middle'}
              height={data.length > 7 && feature !== 'Support Calls' ? 52 : 30}
            />
            <YAxis
              {...AXIS}
              width={46}
              domain={[0, 1]}
              ticks={Y_TICKS}
              tickFormatter={(v) => pct(v, 0)}
            />
            <Tooltip content={<ShapeTip />} cursor={{ stroke: 'rgba(0,59,27,0.18)', strokeDasharray: '4 4' }} />
            <Line
              type="monotone"
              dataKey="train"
              name="Train file"
              stroke={COLORS.teal}
              strokeWidth={2.6}
              dot={{ r: 3.4, strokeWidth: 1.6, fill: '#fff', stroke: COLORS.teal }}
              activeDot={{ r: 5.5, stroke: '#fff', strokeWidth: 2, fill: COLORS.teal }}
              animationDuration={450}
            />
            <Line
              type="monotone"
              dataKey="test"
              name="Test file"
              stroke={COLORS.amber}
              strokeWidth={2.6}
              strokeDasharray="6 4"
              dot={{ r: 3, strokeWidth: 1.6, fill: '#fff', stroke: COLORS.amber }}
              activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2, fill: COLORS.amber }}
              animationDuration={450}
            />
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 10, right: 16, left: -6, bottom: 4 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="label" {...AXIS} tick={{ fill: COLORS.axis, fontSize: 11 }} />
            <YAxis {...AXIS} width={46} domain={[0, 1]} ticks={Y_TICKS} tickFormatter={(v) => pct(v, 0)} />
            <Tooltip content={<ShapeTip />} cursor={{ fill: 'rgba(0,59,27,0.05)' }} />
            <Bar dataKey="train" name="Train file" fill={COLORS.teal} radius={[5, 5, 0, 0]} maxBarSize={38} animationDuration={450} />
            <Bar dataKey="test" name="Test file" fill={COLORS.amber} radius={[5, 5, 0, 0]} maxBarSize={38} animationDuration={450} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

const ALL_FEATURES = [...NUMERIC_EDA, ...CATEGORICAL_EDA];

/* Shared explorer: feature tabs + chart + one-sentence reading. */
export function FeatureShapeExplorer({ eda, className, chartHeight = 260, initialFeature = 'Support Calls' }) {
  const [feature, setFeature] = useState(initialFeature);
  const panelId = useId();
  const numericEntry = eda?.numeric?.find((n) => n.feature === feature);
  const categoricalEntry = eda?.categorical?.find((n) => n.feature === feature);
  const isNumeric = !!numericEntry || (!categoricalEntry && NUMERIC_EDA.includes(feature));
  const data = useMemo(() => {
    if (numericEntry) return numericData(numericEntry);
    if (categoricalEntry) return categoricalData(categoricalEntry);
    return [];
  }, [numericEntry, categoricalEntry]);

  const tabId = (f) => `${panelId}-tab-${ALL_FEATURES.indexOf(f)}`;

  const onTabKeyDown = (event) => {
    const current = ALL_FEATURES.indexOf(feature);
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % ALL_FEATURES.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + ALL_FEATURES.length) % ALL_FEATURES.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = ALL_FEATURES.length - 1;
    else return;
    event.preventDefault();
    const nextFeature = ALL_FEATURES[next];
    setFeature(nextFeature);
    document.getElementById(tabId(nextFeature))?.focus();
  };

  const renderTab = (f, isCat = false) => (
    <button
      key={f}
      id={tabId(f)}
      type="button"
      role="tab"
      aria-selected={feature === f}
      aria-controls={panelId}
      tabIndex={feature === f ? 0 : -1}
      className={cx('shape-tab', isCat && 'is-cat', feature === f && 'is-active')}
      onClick={() => setFeature(f)}
    >
      {f}
    </button>
  );

  return (
    <div className={cx('shape-explorer', className)}>
      <div className="shape-tabs" role="tablist" aria-label="Choose an EDA feature" onKeyDown={onTabKeyDown}>
        {NUMERIC_EDA.map((f) => renderTab(f))}
        <span className="shape-tabs-sep" aria-hidden="true" />
        {CATEGORICAL_EDA.map((f) => renderTab(f, true))}
      </div>

      <div className="shape-legend" aria-hidden="true">
        <span>
          <i className="shape-key train" /> Train file (training-master)
        </span>
        <span>
          <i className="shape-key test" /> Test file (testing-master)
        </span>
        <span className="shape-legend-note">
          <BarChart3 size={12} /> churn rate per bucket
        </span>
      </div>

      <div className="shape-panel" id={panelId} role="tabpanel" aria-labelledby={tabId(feature)}>
        <FeatureShapeChart eda={eda} feature={feature} height={chartHeight} />

        {eda && data.length ? (
          <p className="shape-insight">
            <Info size={13} aria-hidden="true" />
            <span>{insightFor(feature, isNumeric, data)}</span>
          </p>
        ) : (
          <p className="shape-insight shape-insight-loading">
            <span className="site-shimmer site-shimmer-line" aria-hidden="true" />
          </p>
        )}
      </div>
    </div>
  );
}

export default FeatureShapeExplorer;
