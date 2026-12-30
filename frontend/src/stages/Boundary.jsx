import { useEffect, useMemo, useState } from 'react';
import {
  Spline,
  Rows3,
  ScatterChart as ScatterIcon,
  BarChart3,
  MapPin,
  MousePointerClick,
  Gauge,
  CircleSlash,
  ShieldCheck,
  Check,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab } from '../state.jsx';
import {
  StageHeader,
  Card,
  Callout,
  Checkpoint,
  PageNav,
  Loading,
  ErrorNote,
  Badge,
  SectionTitle,
  Segmented,
} from '../components/ui.jsx';
import { HoverTile, HoverPreview, Switch, Term, Spotlight } from '../components/interactive.jsx';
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
import { pct, int, fixed, cx } from '../lib/format.js';

const ANNOTATIONS = {
  'Support Calls': [
    {
      at: '5',
      title: 'Cliff at 5 calls',
      text: 'The rate leaps from the previous bin and stays high. One question — “Support Calls ≥ 5?” — separates two very different populations, which is exactly what a tree split does.',
    },
  ],
  'Payment Delay': [
    {
      at: '16–20',
      title: 'Late-payment cliff',
      text: 'Delay is nearly harmless for 0–15 days, then churn jumps and stays high. In the training file the jump happens even earlier and harder.',
    },
  ],
  'Total Spend': [
    {
      at: '100–200',
      title: 'Low spend, high churn',
      text: 'Churn sits highest at the bottom of the spend range. In the training file every customer below 500 was a hard 100% churn — a rule the testing cohort does not share.',
    },
  ],
  Age: [
    {
      at: '51–55',
      title: 'The 50+ bump',
      text: 'In the training file churn hits 100% above age 50; the testing cohort shows only a modest bump. Non-monotonic either way — one straight slope cannot fit it.',
    },
  ],
  Tenure: [
    {
      at: '25–36',
      title: 'A step in loyalty',
      text: 'Churn jumps up after 24 months in the testing cohort instead of sliding smoothly. Steps favour split-based models.',
    },
  ],
  'Usage Frequency': [
    {
      at: '1–5',
      title: 'Engagement dip',
      text: 'Low usage lines up with higher churn; the difference happens early and then plateaus.',
    },
  ],
  'Last Interaction': [
    {
      at: '1–5',
      title: 'Barely moves',
      text: 'The line is almost flat in the testing cohort. Not every feature carries a useful boundary — noticing which ones do is part of the job.',
    },
  ],
};

function BoundaryTip({ active, payload, label, prevRate }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  const delta = prevRate != null && row.rate != null ? row.rate - prevRate : null;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">Bin {label}</div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.teal }} />
        <span className="tip-name">Churn rate</span>
        <span className="tip-val">{pct(row.rate)}</span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.slate }} />
        <span className="tip-name">Customers</span>
        <span className="tip-val">{int(row.count)}</span>
      </div>
      {delta != null ? (
        <div className="chart-tip-foot">
          {delta >= 0 ? '▲ +' : '▼ −'}
          {Math.abs(delta * 100).toFixed(1)} pp vs previous bin
        </div>
      ) : null}
    </div>
  );
}

function SparkHistogram({ feature, hist, tone }) {
  const counts = tone === 'train' ? hist.train : hist.test;
  const max = Math.max(...counts, 1);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className={cx('spark-hist', `tone-${tone}`)} aria-label={`${feature} histogram`}>
      {counts.map((c, i) => {
        const lo = hist.centers[i] - (hist.centers[1] - hist.centers[0]) / 2;
        const hi = hist.centers[i] + (hist.centers[1] - hist.centers[0]) / 2;
        return (
          <HoverPreview
            key={i}
            preview={
              <div className="cp-card">
                <div className="cp-title">{feature}</div>
                <div className="cp-row">
                  <span>Range</span>
                  <b className="mono">
                    {fixed(Math.max(0, lo), 1)} – {fixed(hi, 1)}
                  </b>
                </div>
                <div className="cp-row">
                  <span>Customers</span>
                  <b className="mono">{int(c)}</b>
                </div>
                <div className="cp-row">
                  <span>Share</span>
                  <b className="mono">{pct(c / total, 2)}</b>
                </div>
              </div>
            }
          >
            <span className="spark-bar-hit">
              <span className="spark-bar" style={{ height: `${Math.max(4, (c / max) * 100)}%` }} />
            </span>
          </HoverPreview>
        );
      })}
    </div>
  );
}

export default function Boundary() {
  const { meta, state, toggleConstraint } = useLab();
  const [eda, setEda] = useState(null);
  const [error, setError] = useState(null);
  const [feature, setFeature] = useState('Support Calls');
  const [source, setSource] = useState('test');
  const [activeNote, setActiveNote] = useState(null);
  const [hoverIdx, setHoverIdx] = useState(null);
  const [pinned, setPinned] = useState(null);

  const load = () => {
    setError(null);
    api.eda().then(setEda).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  const numeric = useMemo(() => {
    if (!eda) return {};
    return Object.fromEntries(eda.numeric.map((n) => [n.feature, n]));
  }, [eda]);

  const headers = (
    <StageHeader
      num="03"
      kicker="Read the boundary"
      title="Let the shape of the data eliminate models before you fit any."
      lede="Every classifier draws a different kind of boundary. Don’t run eight algorithms and crown the luckiest score — look at the boundary the data actually has, and at the constraints your API lives under. Diagnosis first, shortlist second."
    />
  );

  if (error) {
    return (
      <div className="stage">
        {headers}
        <ErrorNote error={error} onRetry={load} />
      </div>
    );
  }
  if (!eda) {
    return (
      <div className="stage">
        {headers}
        <Loading label="Reading churn-rate curves and histograms…" sub="Binning every numeric feature and computing churn rates in both files." />
      </div>
    );
  }

  const f = numeric[feature];
  const annotations = ANNOTATIONS[feature] || [];
  const series = source === 'train' ? f.train : f.test;
  const color = source === 'train' ? COLORS.amber : COLORS.teal;
  const chartData = f.labels.map((label, i) => ({
    label,
    rate: series[i]?.count ? series[i].rate : null,
    count: series[i]?.count ?? 0,
  }));
  const note = annotations.find((a) => a.at === activeNote) || null;
  const hoveredPoint = hoverIdx != null ? chartData[hoverIdx] : null;
  const hoveredPrev = hoverIdx != null && hoverIdx > 0 ? chartData[hoverIdx - 1] : null;
  const activeConstraintCount = Object.values(state.constraints).filter(Boolean).length;

  return (
    <div className="stage">
      {headers}

      <div className="grid cols-3 gap-md">
        <HoverTile
          icon={Rows3}
          tone="blue"
          title="1 · Size & shape"
          main={
            <>
              <b>{int(eda.size.trainRows + eda.size.testRows)}</b> labelled rows, only{' '}
              <b>{eda.size.rawFeatures}</b> raw features
            </>
          }
          reveal="Tall & narrow (N ≫ P): anything scaling with pairwise distances or storing every row per request is a bad fit for training and for the API."
        />
        <HoverTile
          icon={Spline}
          tone="teal"
          title="2 · Linearity vs cliffs"
          main={
            <>
              Flat plateaus, then sudden jumps — e.g. Support Calls at <b>5</b>
            </>
          }
          reveal="The boundary is piecewise and threshold-shaped, not a straight line. Trees split natively; linear models need engineered bins to bend."
        />
        <HoverTile
          icon={BarChart3}
          tone="violet"
          title="3 · Distribution shapes"
          main={
            <>
              Numeric columns are flat, box-like — <b>not</b> bell curves
            </>
          }
          reveal="Gaussian Naive Bayes assumes bell curves and independent features. Both assumptions fail here, and mixed types rule out anything needing tidy geometry."
        />
      </div>

      <SectionTitle sub="Pick a feature, switch between the two files, then hover any point or select an annotation pin. The highlighted note tells you what an engineer would take from that shape.">
        The boundary explorer
      </SectionTitle>
      <Card className="pad">
        <div className="explorer-controls">
          <div className="pills">
            {eda.numeric.map((n) => (
              <button
                key={n.feature}
                type="button"
                className={cx('pill', feature === n.feature && 'active')}
                onClick={() => {
                  setFeature(n.feature);
                  setActiveNote(null);
                  setHoverIdx(null);
                }}
              >
                {n.feature}
              </button>
            ))}
          </div>
          <Segmented
            size="sm"
            value={source}
            onChange={(v) => {
              setSource(v);
              setHoverIdx(null);
            }}
            options={[
              { value: 'test', label: 'Testing cohort' },
              { value: 'train', label: 'Training file' },
            ]}
          />
        </div>

        <div className="annotation-row">
          <span className="annotation-label">
            <MapPin size={13} /> Annotations
          </span>
          {annotations.map((a) => (
            <button
              key={a.at}
              type="button"
              className={cx('annotation-chip', activeNote === a.at && 'active')}
              onClick={() => setActiveNote(activeNote === a.at ? null : a.at)}
            >
              <span className="annotation-pin" />
              {a.title}
              <span className="annotation-at mono">bin {a.at}</span>
            </button>
          ))}
          <span className="annotation-hint">
            <MousePointerClick size={13} /> or hover the curve
          </span>
        </div>

        <ChartFrame
          title={`${feature} → churn ${source === 'train' ? 'in the training file' : 'in the testing cohort'}`}
          sub={`${int(series.reduce((a, b) => a + b.count, 0))} customers across ${f.labels.length} bins · overall churn ${pct(
            eda.size[source === 'train' ? 'trainChurnRate' : 'testChurnRate'],
          )}`}
          height={320}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              margin={{ top: 16, right: 18, left: 0, bottom: 6 }}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <CartesianGrid {...GRID} />
              <XAxis dataKey="label" {...AXIS} interval={0} tick={{ fill: COLORS.axis, fontSize: 10.5 }} />
              <YAxis
                domain={[0, 1]}
                ticks={[0, 0.25, 0.5, 0.75, 1]}
                tickFormatter={(v) => `${Math.round(v * 100)}%`}
                {...AXIS}
                width={46}
              />
              <Tooltip
                cursor={{ stroke: 'rgba(0,59,27,0.22)', strokeDasharray: '4 4' }}
                content={<BoundaryTip prevRate={hoveredPrev?.rate ?? null} />}
              />
              {activeNote ? (
                <ReferenceLine x={activeNote} stroke={COLORS.amber} strokeDasharray="4 4" strokeWidth={1.5} />
              ) : null}
              <Line
                type="linear"
                dataKey="rate"
                name="Churn rate"
                stroke={color}
                strokeWidth={2.8}
                isAnimationActive
                animationDuration={500}
                activeDot={false}
                dot={(props) => {
                  const { cx: px, cy: py, index, payload } = props;
                  const isActive = activeNote === payload.label || hoverIdx === index;
                  return (
                    <g key={`dot-${index}`}>
                      {isActive ? (
                        <circle cx={px} cy={py} r={11} fill={color} opacity={0.18}>
                          <animate attributeName="r" values="8;14;8" dur="1.4s" repeatCount="indefinite" />
                        </circle>
                      ) : null}
                      <circle
                        cx={px}
                        cy={py}
                        r={isActive ? 5.5 : 3.8}
                        fill="#FFFFFF"
                        stroke={color}
                        strokeWidth={isActive ? 3.2 : 2.2}
                        style={{ cursor: 'crosshair', transition: 'r .15s ease' }}
                        onMouseEnter={() => setHoverIdx(index)}
                      />
                    </g>
                  );
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartFrame>

        <div className={cx('insight-strip', note ? 'note' : hoveredPoint ? 'hover' : 'idle')}>
          {note ? (
            <>
              <span className="insight-strip-tag">
                <MapPin size={12} /> {note.title}
              </span>
              <span>{note.text}</span>
            </>
          ) : hoveredPoint ? (
            <>
              <span className="insight-strip-tag">
                <MousePointerClick size={12} /> Bin {hoveredPoint.label}
              </span>
              <span>
                <b>{pct(hoveredPoint.rate)}</b> churn across <b>{int(hoveredPoint.count)}</b> customers
                {hoveredPrev ? (
                  <>
                    {' '}
                    — {hoveredPoint.rate >= hoveredPrev.rate ? 'up' : 'down'}{' '}
                    <b>{Math.abs((hoveredPoint.rate - hoveredPrev.rate) * 100).toFixed(1)} pp</b> versus the previous bin
                  </>
                ) : null}
                .
              </span>
            </>
          ) : (
            <span>Hover a point on the curve, or click an annotation chip, to read what the shape implies.</span>
          )}
        </div>

        <p className="table-note">
          Compare with <b>Terms</b> in mind: a{' '}
          <Term id="rocAuc">model boundary</Term> that can only add straight slopes has to approximate these steps.
          A tree asks yes/no questions like “Support Calls ≥ 5?” and lands exactly on the cliff.
        </p>
      </Card>

      <SectionTitle sub="Each mini-chart is the distribution of one numeric column in the testing cohort. Hover the bars for counts; notice how box-like they are.">
        Feature distributions — what the models are allowed to assume
      </SectionTitle>
      <Card className="pad">
        <div className="hist-grid">
          {eda.numeric.map((n, idx) => (
            <div className="hist-cell" key={n.feature}>
              <div className="hist-top">
                <span className="hist-name">{n.feature}</span>
                <span className="hist-corr mono">
                  corr {n.corr.test >= 0 ? '+' : '−'}
                  {Math.abs(n.corr.test).toFixed(2)}
                </span>
              </div>
              <SparkHistogram feature={n.feature} hist={n.hist} tone={idx % 2 === 0 ? 'test' : 'train'} />
              <div className="hist-foot mono">
                {fixed(Math.min(...n.hist.centers), 0)} – {fixed(Math.max(...n.hist.centers), 0)}
              </div>
            </div>
          ))}
        </div>
        <p className="table-note">
          Amber bars use the training file, teal use the testing cohort — flip a card’s bars in your head: most columns
          are almost uniform boxes, not Gaussian bells. Features are also clearly dependent on each other (support
          calls, tenure and payment delay move churn together), which breaks Naive Bayes’ independence assumption.
        </p>
      </Card>

      <SectionTitle
        sub="Now combine the data facts with the constraints of the system you are shipping. Toggle a constraint and watch the verdicts change — nothing here needed a score."
      >
        The elimination board — before a single model is fit
      </SectionTitle>

      <Card className="pad constraints-card">
        <div className="constraints-head">
          <div>
            <div className="card-kicker">
              <Gauge size={14} /> Engineering constraints
            </div>
            <div className="constraints-sub">
              These come from the product, not the data: a FastAPI churn score is needed for one customer at a time,
              and the retention team needs a ranked risk score. Any constraint switched on <b>vetoes</b> models that
              cannot meet it.
            </div>
          </div>
          <Badge tone="slate">{activeConstraintCount} of {meta.constraints.length} active</Badge>
        </div>
        <div className="constraint-grid">
          {meta.constraints.map((c) => (
            <label className={cx('constraint-row', state.constraints[c.id] && 'on')} key={c.id}>
              <Switch checked={!!state.constraints[c.id]} onChange={() => toggleConstraint(c.id)} label={c.label} />
              <span className="constraint-text">
                <span className="constraint-label">{c.label}</span>
                <span className="constraint-detail">{c.detail}</span>
              </span>
            </label>
          ))}
        </div>
      </Card>

      <div className="board-grid">
        {meta.shortlist.map((m) => {
          const vetoes = m.vetoes.filter((v) => state.constraints[v.constraint]);
          const eliminated = vetoes.length > 0;
          const tone = eliminated ? 'slate' : m.tone;
          const verdict = eliminated ? 'Drop (vetoed)' : m.base_verdict;
          const isPinned = pinned === m.id;
          return (
            <Spotlight
              key={m.id}
              className={cx('board-card', `tone-${tone}`, eliminated && 'eliminated', isPinned && 'pinned')}
              onClick={() => setPinned(isPinned ? null : m.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setPinned(isPinned ? null : m.id);
                }
              }}
            >
              <div className="board-top">
                <div>
                  <div className="board-name">{m.name}</div>
                  <div className="board-family">{m.family}</div>
                </div>
                <Badge tone={tone === 'slate' ? 'slate' : tone} dot>
                  {verdict}
                </Badge>
              </div>
              <p className="board-geometry">{m.geometry}</p>
              {eliminated ? (
                <div className="board-veto">
                  <CircleSlash size={14} />
                  <span>{vetoes[0].text}</span>
                </div>
              ) : (
                <div className="board-reason">
                  <ShieldCheck size={14} />
                  <span>{m.evidence[0]}</span>
                </div>
              )}
              <div className="board-evidence">
                <div className="board-evidence-inner">
                  <div className="board-evidence-title">Evidence from this data</div>
                  <ul>
                    {m.evidence.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                  {vetoes.length > 1 ? (
                    <div className="board-veto-extra">
                      Also vetoed by: {vetoes.slice(1).map((v) => v.text).join(' ')}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="board-hint">
                {eliminated ? 'Re-enable a constraint to un-veto it' : 'Hover / tap for the full evidence'}
              </div>
            </Spotlight>
          );
        })}
      </div>

      <div className="legend-inline">
        <span>
          <i className="legend-dot slate" /> Drop — fails a constraint or a data assumption
        </span>
        <span>
          <i className="legend-dot blue" /> Baseline only — the floor to beat
        </span>
        <span>
          <i className="legend-dot violet" /> Debug tool — read the rules, then move on
        </span>
        <span>
          <i className="legend-dot amber" /> Contender — test it and check cost
        </span>
        <span>
          <i className="legend-dot teal" /> Primary candidate — take to the Arena
        </span>
      </div>

      <Callout tone="teal" title="Your shortlist heading into the Arena">
        <b>Logistic Regression</b> as the baseline (fast, interpretable floor), <b>Decision Tree</b> to peek at the
        rules, <b>Random Forest</b> as the bagging contender, and <b>HistGradientBoosting / XGBoost</b> as primary
        candidates. Gaussian Naive Bayes is dropped on its assumptions; KNN and kernel SVM are dropped — or kept only
        for small offline experiments — by the latency and scale constraints. Notice: the board changes if you relax a
        constraint, so the shortlist is a product of <i>data + context</i>, not a universal ranking.
      </Callout>

      <Checkpoint
        id="boundary"
        question="Binned churn is flat for 0–4 support calls, jumps from ~28% to ~60% at 5 calls, then stays flat. Which statement is right?"
        options={[
          'Logistic Regression will capture this automatically because the relationship is monotonic.',
          'A tree can isolate the jump with a few splits; Logistic Regression would need engineered bins or interaction terms to bend around it.',
          'Gaussian Naive Bayes is the best choice because the jump is a probability event.',
          'The jump proves the data is noisy and no model can use it.',
        ]}
        correct={1}
        explanation="A straight-line log-odds boundary has one slope per feature, so it can only approximate a flat-then-jump curve. An axis-aligned split at Support Calls ≥ 5 captures it in one question. That is why the arena will separate the linear baseline from the tree ensembles — and why adding threshold bins can later lift the linear model."
        wrongHint="Think about the shape each model can draw: one straight line, or many yes/no splits?"
      />

      <PageNav current="boundary" />
    </div>
  );
}
