import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  BarChart,
  Bar,
  ComposedChart,
} from 'recharts';

export const COLORS = {
  teal: '#14532D',
  amber: '#C06A00',
  rose: '#BA1A1A',
  blue: '#1D5C7A',
  violet: '#6D3C8C',
  slate: '#7C877E',
  grid: '#E1E7DC',
  axis: '#5F6B62',
};

export const TONE_HEX = {
  teal: COLORS.teal,
  amber: COLORS.amber,
  rose: COLORS.rose,
  blue: COLORS.blue,
  violet: COLORS.violet,
  slate: COLORS.slate,
};

export function ChartTip({ active, payload, label, format, labelPrefix = '' }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="chart-tip">
      {label !== undefined && label !== null ? (
        <div className="chart-tip-title">
          {labelPrefix}
          {label}
        </div>
      ) : null}
      {payload.map((p, i) => {
        const color = p.color || p.stroke || p.fill || COLORS.slate;
        const name = p.name || p.dataKey;
        const value =
          format && p.value !== undefined && p.value !== null
            ? format(p.value, name, p.payload)
            : p.value;
        return (
          <div className="chart-tip-row" key={`${name}-${i}`}>
            <span className="tip-dot" style={{ background: color }} />
            <span className="tip-name">{name}</span>
            <span className="tip-val">{value}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ChartFrame({ title, sub, children, height = 280, right, className }) {
  return (
    <div className={`chart-frame ${className || ''}`}>
      {title || right ? (
        <div className="chart-head">
          <div>
            {title ? <div className="chart-title">{title}</div> : null}
            {sub ? <div className="chart-sub">{sub}</div> : null}
          </div>
          {right ? <div className="chart-right">{right}</div> : null}
        </div>
      ) : null}
      <div style={{ width: '100%', height }}>{children}</div>
    </div>
  );
}

export const AXIS = {
  stroke: COLORS.axis,
  tick: { fill: COLORS.axis, fontSize: 11.5 },
  tickLine: false,
  axisLine: { stroke: COLORS.grid },
};

export const GRID = {
  stroke: COLORS.grid,
  strokeDasharray: '3 4',
  vertical: false,
};

export const LEGEND = {
  wrapperStyle: { fontSize: 12, color: COLORS.axis, paddingTop: 6 },
  iconType: 'circle',
  iconSize: 8,
};

export {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  BarChart,
  Bar,
  ComposedChart,
};
