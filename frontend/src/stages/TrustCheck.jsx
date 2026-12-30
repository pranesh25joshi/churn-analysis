import { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  ArrowRight,
  Check,
  TriangleAlert,
  GitCompareArrows,
  LineChart as LineIcon,
  Layers,
  FlaskRound,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab, navigateTo } from '../state.jsx';
import {
  StageHeader,
  Card,
  Callout,
  Checkpoint,
  PageNav,
  Reveal,
  Loading,
  ErrorNote,
  Badge,
  Stat,
  SectionTitle,
} from '../components/ui.jsx';
import {
  ChartFrame,
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AXIS,
  GRID,
  COLORS,
} from '../components/charts.jsx';
import { pct, int, fixed, cx } from '../lib/format.js';

const NUMERIC_PILLS = [
  'Support Calls',
  'Payment Delay',
  'Total Spend',
  'Age',
  'Tenure',
  'Usage Frequency',
  'Last Interaction',
];

function ExplorerTip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  const isCat = row.trainShare !== undefined;
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">{label}</div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.amber }} />
        <span className="tip-name">Training file</span>
        <span className="tip-val">
          {pct(row.trainRate)} <small>n={int(row.trainCount)}</small>
        </span>
      </div>
      <div className="chart-tip-row">
        <span className="tip-dot" style={{ background: COLORS.teal }} />
        <span className="tip-name">Testing file</span>
        <span className="tip-val">
          {pct(row.testRate)} <small>n={int(row.testCount)}</small>
        </span>
      </div>
      {isCat ? (
        <div className="chart-tip-foot">
          Share of file — train {pct(row.trainShare)} · test {pct(row.testShare)}
        </div>
      ) : null}
    </div>
  );
}

export default function TrustCheck() {
  const { meta, settings, setStrategy } = useLab();
  const [eda, setEda] = useState(null);
  const [drift, setDrift] = useState(null);
  const [error, setError] = useState(null);
  const [explorer, setExplorer] = useState({ kind: 'numeric', id: 'Support Calls' });

  const load = () => {
    setError(null);
    Promise.all([api.eda(), api.drift()])
      .then(([e, d]) => {
        setEda(e);
        setDrift(d);
      })
      .catch((err) => setError(err.message));
  };
  useEffect(load, []);

  const headers = (
    <StageHeader
      num="02"
      kicker="Trust check"
      title="Trust the data before you trust the score."
      lede="Before choosing a model, ask whether the two files even describe the same world. If you train on rules that do not exist in the file you are tested on, no algorithm can save you. Compare the files feature by feature — the differences are dramatic."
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
  if (!eda || !drift) {
    return (
      <div className="stage">
        {headers}
        <Loading
          label="Comparing the two files…"
          sub="Binned churn rates per feature, plus an adversarial validation model that tries to guess which CSV a row came from."
        />
      </div>
    );
  }

  const numeric = Object.fromEntries(eda.numeric.map((n) => [n.feature, n]));
  const categorical = Object.fromEntries(eda.categorical.map((c) => [c.feature, c]));
  const size = eda.size;
  const adv = drift.adversarial;
  const merged = drift.merged;

  const numericData = explorer.kind === 'numeric' ? numeric[explorer.id] : null;
  const catData = explorer.kind === 'categorical' ? categorical[explorer.id] : null;

  const lineData = numericData
    ? numericData.labels.map((label, i) => ({
        label,
        trainRate: numericData.train[i]?.count ? numericData.train[i].rate : null,
        testRate: numericData.test[i]?.count ? numericData.test[i].rate : null,
        trainCount: numericData.train[i]?.count ?? 0,
        testCount: numericData.test[i]?.count ?? 0,
      }))
    : [];

  const barData = catData
    ? catData.rows.map((r) => ({ label: r.value, ...r }))
    : [];

  const explorerMeta = numericData || catData;

  const strategyOrder = ['original_split', 'merged', 'clean_cohort'];
  const letters = { original_split: 'A', merged: 'B', clean_cohort: 'C' };
  const strategies = Object.fromEntries(meta.strategies.map((s) => [s.id, s]));

  return (
    <div className="stage">
      {headers}

      <div className="grid cols-4 gap-md">
        <Stat
          label="Adversarial validation AUC"
          value={fixed(adv.auc, 3)}
          sub="Can a model tell the two CSVs apart without seeing Churn?"
          tone="rose"
          icon={ShieldAlert}
        />
        <Stat
          label="Monthly contract churn"
          value={
            <span className="stat-split">
              {pct(merged.monthly.train, 0)} <ArrowRight size={14} /> {pct(merged.monthly.test, 0)}
            </span>
          }
          sub="training file → testing file"
          tone="amber"
          icon={GitCompareArrows}
        />
        <Stat
          label="If files are merged"
          value={pct(merged.monthly.merged, 0)}
          sub={`Monthly churn becomes a blend of two contradictory rules (n=${int(merged.monthly.mergedN)})`}
          tone="violet"
          icon={Layers}
        />
        <Stat
          label="Correlation flip: Tenure vs Churn"
          value={
            <span className="stat-split">
              {fixed(numeric.Tenure.corr.train, 2)} <ArrowRight size={14} /> +{fixed(numeric.Tenure.corr.test, 2)}
            </span>
          }
          sub="The direction of a relationship changes between files"
          tone="blue"
          icon={LineIcon}
        />
      </div>

      <SectionTitle sub="Each rule is evaluated inside both files. A well-behaved train/test split should give nearly the same churn rate on both sides.">
        Same rule, two different realities
      </SectionTitle>
      <Card className="pad rules-card">
        <div className="rule-head">
          <span>Rule</span>
          <span className="rule-origin train">training-master.csv</span>
          <span className="rule-origin test">testing-master.csv</span>
          <span className="rule-gap-head">Gap</span>
        </div>
        {eda.rules.map((r) => {
          const gap = r.test.rate - r.train.rate;
          return (
            <div className="rule-row" key={r.rule}>
              <div className="rule-name">{r.rule}</div>
              <div className="rule-bar-cell">
                <div className="hbar">
                  <div className="hbar-fill amber" style={{ width: `${r.train.rate * 100}%` }} />
                </div>
                <div className="hbar-meta">
                  <b>{pct(r.train.rate)}</b>
                  <span>n={int(r.train.n)}</span>
                </div>
              </div>
              <div className="rule-bar-cell">
                <div className="hbar">
                  <div className="hbar-fill teal" style={{ width: `${r.test.rate * 100}%` }} />
                </div>
                <div className="hbar-meta">
                  <b>{pct(r.test.rate)}</b>
                  <span>n={int(r.test.n)}</span>
                </div>
              </div>
              <div className={cx('rule-gap', Math.abs(gap) > 0.15 ? 'big' : '')}>
                {gap >= 0 ? '+' : '−'}
                {Math.abs(gap * 100).toFixed(1)} pp
              </div>
            </div>
          );
        })}
        <p className="table-note">
          In the training file, rules like “Age over 50” or “Total Spend under 500” are effectively hard laws (churn
          rate 100%). The testing file mostly ignores them. This is <b>concept drift</b>: the relationship between
          features and the label itself changed between the two cohorts.
        </p>
      </Card>

      <SectionTitle sub="Pick a feature and compare its churn-rate curve in both files. Flat plateaus followed by sudden cliffs mean the boundary is piecewise, not a straight slope.">
        Feature-by-feature explorer
      </SectionTitle>
      <Card className="pad">
        <div className="pill-rows">
          <div className="pill-row">
            <span className="pill-row-label">Numeric</span>
            <div className="pills">
              {NUMERIC_PILLS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={cx('pill', explorer.kind === 'numeric' && explorer.id === f && 'active')}
                  onClick={() => setExplorer({ kind: 'numeric', id: f })}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="pill-row">
            <span className="pill-row-label">Categorical</span>
            <div className="pills">
              {['Contract Length', 'Gender', 'Subscription Type'].map((f) => (
                <button
                  key={f}
                  type="button"
                  className={cx('pill', explorer.kind === 'categorical' && explorer.id === f && 'active')}
                  onClick={() => setExplorer({ kind: 'categorical', id: f })}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        <ChartFrame
          title={`${explorerMeta.feature} — churn rate by bin`}
          sub={
            explorer.kind === 'numeric'
              ? 'Share of customers in each bin who churned. Hover for sample sizes.'
              : 'Share of customers in each category who churned. Hover for shares and sample sizes.'
          }
          height={310}
        >
          <ResponsiveContainer width="100%" height="100%">
            {explorer.kind === 'numeric' ? (
              <LineChart data={lineData} margin={{ top: 8, right: 16, left: 0, bottom: 6 }}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="label" {...AXIS} interval={0} tick={{ fill: COLORS.axis, fontSize: 10.5 }} />
                <YAxis
                  domain={[0, 1]}
                  ticks={[0, 0.25, 0.5, 0.75, 1]}
                  tickFormatter={(v) => `${Math.round(v * 100)}%`}
                  {...AXIS}
                  width={46}
                />
                <Tooltip content={<ExplorerTip />} />
                <Line
                  type="linear"
                  dataKey="trainRate"
                  name="training-master.csv"
                  stroke={COLORS.amber}
                  strokeWidth={2.4}
                  dot={{ r: 3.2, fill: COLORS.amber, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls
                />
                <Line
                  type="linear"
                  dataKey="testRate"
                  name="testing-master.csv"
                  stroke={COLORS.teal}
                  strokeWidth={2.6}
                  dot={{ r: 3.4, fill: COLORS.teal, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls
                />
              </LineChart>
            ) : (
              <BarChart data={barData} margin={{ top: 8, right: 16, left: 0, bottom: 6 }} barGap={6}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="label" {...AXIS} tick={{ fill: COLORS.axis, fontSize: 12 }} />
                <YAxis
                  domain={[0, 1]}
                  ticks={[0, 0.25, 0.5, 0.75, 1]}
                  tickFormatter={(v) => `${Math.round(v * 100)}%`}
                  {...AXIS}
                  width={46}
                />
                <Tooltip content={<ExplorerTip />} cursor={{ fill: 'rgba(0,59,27,0.045)' }} />
                <Bar dataKey="trainRate" name="training-master.csv" fill={COLORS.amber} radius={[4, 4, 0, 0]} maxBarSize={54} />
                <Bar dataKey="testRate" name="testing-master.csv" fill={COLORS.teal} radius={[4, 4, 0, 0]} maxBarSize={54} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </ChartFrame>
        <div className="chart-legend-inline">
          <span>
            <i className="legend-dot amber" /> training-master.csv ({int(size.trainRows)} rows)
          </span>
          <span>
            <i className="legend-dot teal" /> testing-master.csv ({int(size.testRows)} rows)
          </span>
        </div>
        {explorer.kind === 'numeric' && explorer.id === 'Support Calls' ? (
          <p className="table-note">
            Read the teal line: churn sits near 23–28% for 0–4 support calls, leaps to about 60% at 5 calls, then
            stays flat. That is a <b>step</b>, not a slope. The amber (training) line leaps even harder: 100% from 6
            calls onward, and 95% at 5.
          </p>
        ) : null}
        {explorer.kind === 'numeric' && explorer.id === 'Age' ? (
          <p className="table-note">
            Training file: churn falls from 18–50, then <b>jumps to 100%</b> above 50 — a cliff no straight line fits
            well. Testing file: nearly flat across ages, with only a small bump above 50. Same feature, different rule.
          </p>
        ) : null}
        {explorer.kind === 'categorical' && explorer.id === 'Contract Length' ? (
          <p className="table-note">
            Training file: Monthly contracts churn <b>100%</b> of the time, Annual and Quarterly about 46%. Testing
            file: Monthly is only ~52% — barely above Annual (~46%). The training rule simply does not hold on the
            test cohort.
          </p>
        ) : null}
      </Card>

      <div className="grid cols-2 gap-md">
        <Card className="pad">
          <div className="card-kicker">
            <ShieldAlert size={14} /> Adversarial validation
          </div>
          <h3 className="card-title">Can a model tell which file a row came from?</h3>
          <p className="body-text">
            Hide <code>Churn</code> completely. Add a fake label — 0 for rows from the training file, 1 for rows from
            the testing file — and train a classifier to predict <i>the file</i> from the other ten columns.
          </p>
          <div className="adv-meter">
            <div className="adv-meter-labels">
              <span>0.50 · indistinguishable</span>
              <span>1.00 · obviously different</span>
            </div>
            <div className="adv-track">
              <div className="adv-middle" />
              <div className="adv-marker" style={{ left: `${((adv.auc - 0.5) / 0.5) * 100}%` }}>
                <span className="adv-marker-val">{fixed(adv.auc, 3)}</span>
              </div>
            </div>
          </div>
          <div className="fact-row">
            <div>
              <span>Adversarial ROC-AUC</span>
              <b className="mono">{fixed(adv.auc, 4)}</b>
            </div>
            <div>
              <span>3-fold scores</span>
              <b className="mono">{adv.folds.map((f) => fixed(f, 3)).join(' · ')}</b>
            </div>
            <div>
              <span>Sample</span>
              <b className="mono">{int(adv.n)} rows</b>
            </div>
          </div>
          <p className="body-text muted">
            Identical distributions would score near <b>0.50</b> (a coin flip). {fixed(adv.auc, 2)} means the files
            are clearly distinguishable populations even without the label. Any model trained on one file is learning
            a world that looks different from the other.
          </p>
          <Reveal prompt="An adversarial AUC of 0.75 — what does that imply for a churn model trained on the training file and evaluated on the testing file?">
            <p>
              The churn model will partly learn <i>which file a customer looks like it came from</i>, not just what
              drives churn. When evaluated on the other file, its rules misfire: recall can look great while
              precision collapses. That is why the next decision — which data to train on — matters more than which
              classifier you pick.
            </p>
          </Reveal>
        </Card>

        <Card className="pad">
          <div className="card-kicker">
            <GitCompareArrows size={14} /> Correlation flip
          </div>
          <h3 className="card-title">Even the direction of relationships changes</h3>
          <p className="body-text">
            Pearson correlation of each numeric feature with <code>Churn</code>, computed separately in each file.
            The amber bar is the training file, teal is the testing file.
          </p>
          <div className="corr-list">
            {eda.numeric.map((n) => {
              const tr = n.corr.train;
              const te = n.corr.test;
              return (
                <div className="corr-row" key={n.feature}>
                  <div className="corr-name">{n.feature}</div>
                  <div className="corr-bars">
                    <div className="corr-bar-line">
                      <div
                        className={cx('corr-bar', tr >= 0 ? 'pos amber' : 'neg amber')}
                        style={{ width: `${Math.min(1, Math.abs(tr)) * 50}%` }}
                      />
                      <span className="corr-val mono">{tr >= 0 ? '+' : '−'}{Math.abs(tr).toFixed(2)}</span>
                    </div>
                    <div className="corr-bar-line">
                      <div
                        className={cx('corr-bar', te >= 0 ? 'pos teal' : 'neg teal')}
                        style={{ width: `${Math.min(1, Math.abs(te)) * 50}%` }}
                      />
                      <span className="corr-val mono">{te >= 0 ? '+' : '−'}{Math.abs(te).toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="table-note">
            Tenure flips from a weak negative to a clear positive correlation; Payment Delay more than doubles
            (+0.31 → +0.56); Total Spend and Last Interaction nearly vanish. A feature's “effect” is a property of
            the data you train on, not a universal truth.
          </p>
        </Card>
      </div>

      <SectionTitle sub="This is the real engineering decision of the stage. Pick one — it becomes the dataset setting for the whole lab.">
        So which data do you train on?
      </SectionTitle>

      <div className="strategy-grid">
        {strategyOrder.map((id) => {
          const s = strategies[id];
          const active = settings.strategy === id;
          return (
            <div className={cx('strategy-card', active && 'active', s.recommended && 'recommended')} key={id}>
              <div className="strategy-top">
                <span className="strategy-letter">{letters[id]}</span>
                <Badge tone={s.recommended ? 'teal' : id === 'merged' ? 'rose' : 'amber'}>{s.tagline}</Badge>
              </div>
              <div className="strategy-title">{s.title}</div>
              <p className="strategy-summary">{s.summary}</p>
              <div className="strategy-points">
                <div className="sp-row pro">
                  <span className="sp-tag">Pro</span>
                  <span>{s.pro}</span>
                </div>
                <div className="sp-row con">
                  <span className="sp-tag">Con</span>
                  <span>{s.con}</span>
                </div>
              </div>

              {id === 'original_split' ? (
                <div className="strategy-evidence">
                  <b>What the numbers say:</b> the two files churn at {pct(size.trainChurnRate)} vs{' '}
                  {pct(size.testChurnRate)}, with the rule collapses shown above. Run this strategy in the Arena to see
                  the train → test crash first-hand.
                </div>
              ) : null}
              {id === 'merged' ? (
                <div className="strategy-evidence">
                  <b>What the numbers say:</b> {int(merged.rows)} rows, but {pct(merged.trainShare, 0)} come from the
                  training file. “Contract = Monthly” becomes {pct(merged.monthly.merged)} churn — a weighted mash of{' '}
                  {pct(merged.monthly.train, 0)} and {pct(merged.monthly.test, 0)}. Two identical-looking customers can
                  carry opposite labels.
                </div>
              ) : null}
              {id === 'clean_cohort' ? (
                <div className="strategy-evidence">
                  <b>What the numbers say:</b> {int(size.testRows)} rows from one consistent rulebook, giving{' '}
                  {int(Math.round(size.testRows * 0.8))} training rows and {int(size.testRows - Math.round(size.testRows * 0.8))}{' '}
                  untouched holdout rows. Plenty for a churn model; the structure is learnable without contradictory labels.
                </div>
              ) : null}

              <button
                type="button"
                className={cx('btn', active ? 'selected' : 'ghost', 'strategy-btn')}
                onClick={() => setStrategy(id)}
              >
                {active ? (
                  <>
                    <Check size={15} /> Your lab uses this strategy
                  </>
                ) : (
                  <>Use this strategy</>
                )}
              </button>
            </div>
          );
        })}
      </div>

      <Callout tone="teal" title={`Your lab is set to: ${strategies[settings.strategy]?.title}`}>
        Every experiment from here — Feature Lab, Arena, error analysis, threshold tuning and the prediction form —
        uses this dataset. Switch any time: old runs stay saved under their own settings, and the Arena simply shows
        the runs for your current setup.
      </Callout>

      <Callout tone="blue" title="What a real engineer does with the original split">
        Run it once as a diagnostic (the Arena does when you pick it) and log the drop: it proves drift. But you do
        not ship a model trained on rules that no longer hold. You retrain on the cohort that matches current
        customers — the clean testing cohort — and set up monitoring to catch the next drift.
      </Callout>

      <Checkpoint
        id="trust"
        question="Adversarial validation gives ROC-AUC 0.75 when predicting which CSV a row came from, without using Churn. What does that mean?"
        options={[
          'The churn model will be 75% accurate on the test file.',
          'The two files come from meaningfully different distributions, so a model trained on one may not generalise to the other.',
          'The Churn label is leaking into the features.',
          'Nothing — AUC below 0.8 is just noise.',
        ]}
        correct={1}
        explanation="A classifier with no access to Churn can already tell the files apart with 0.75 AUC (0.50 = identical populations). The inputs themselves are distributed differently, so relationships learned in one file need not hold in the other — the definition of dataset shift."
        wrongHint="Remember the fake label: the adversarial model never sees Churn. It only tries to recognise the file a row came from."
      />

      <PageNav current="trust" />
    </div>
  );
}
