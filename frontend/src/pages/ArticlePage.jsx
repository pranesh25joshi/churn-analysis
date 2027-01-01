import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Lightbulb,
} from 'lucide-react';
import { useLab } from '../state.jsx';
import { cx, fixed, int, kbSize, ms, pct, pickWinner, pp, round5, runKey, signed } from '../lib/format.js';
import { FeatureShapeExplorer } from '../components/featureShape.jsx';
import {
  MODEL_ORDER,
  RATIOS,
  useArticleData,
} from './article/useArticleData.js';
import {
  ArtError,
  ArtSkeleton,
  ArticleCostCurve,
  CalibrationChart,
  ContractDriftChart,
  DecileTable,
  FeatureRunsChart,
  ModelRaceChart,
  PairedSplitChart,
  RulesTable,
} from './article/ArticleCharts.jsx';

const CHAPTERS = [
  { id: 'ch-files', num: '01', short: 'Two files', title: 'Two files, two different companies' },
  { id: 'ch-drift', num: '02', short: 'Drift', title: 'I checked whether the files even agree' },
  { id: 'ch-boundary', num: '03', short: 'Boundaries', title: 'Churn doesn’t move in straight lines' },
  { id: 'ch-ratios', num: '04', short: 'Ratios', title: 'I tried ratios next' },
  { id: 'ch-bins', num: '05', short: 'Bins', title: 'The fix was geometry, not a fancier model' },
  { id: 'ch-models', num: '06', short: 'Model race', title: 'Then I raced six models' },
  { id: 'ch-mistakes', num: '07', short: 'Mistakes', title: 'The split that lied to me' },
  { id: 'ch-threshold', num: '08', short: 'Threshold', title: 'A probability is not a decision' },
  { id: 'ch-one-customer', num: '09', short: 'One customer', title: 'One customer, scored end to end' },
  { id: 'ch-differently', num: '10', short: 'Differently', title: 'What I’d do differently' },
];

const RACE_CFG = { strategy: 'clean_cohort', features: RATIOS, binNumeric: true };
const PROFILE_FIELDS = [
  'Age',
  'Gender',
  'Tenure',
  'Usage Frequency',
  'Support Calls',
  'Payment Delay',
  'Subscription Type',
  'Contract Length',
  'Total Spend',
  'Last Interaction',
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

function InlineSkel() {
  return <span className="site-shimmer site-shimmer-inline" aria-hidden="true" />;
}

function Chapter({ id, num, kicker, title, lede, active, children }) {
  return (
    <section id={id} className={cx('art-chapter', active && 'is-active')} aria-labelledby={`${id}-title`}>
      <div className="art-chapter-head">
        <span className="art-chapter-num mono">{num}</span>
        <span className="art-chapter-kicker mono">{kicker}</span>
      </div>
      <h2 id={`${id}-title`} className="art-chapter-title">
        {title}
      </h2>
      {lede ? <p className="art-chapter-lede">{lede}</p> : null}
      <div className="art-prose">{children}</div>
    </section>
  );
}

function Figure({ caption, children, className }) {
  return (
    <figure className={cx('art-figure', className)}>
      <div className="art-figure-body">{children}</div>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

function MastStat({ label, loading, children, sub }) {
  return (
    <div className="art-mast-stat">
      <span className="art-mast-stat-label mono">{label}</span>
      <span className="art-mast-stat-value">{loading ? <InlineSkel /> : children}</span>
      <span className="art-mast-stat-sub">{sub}</span>
    </div>
  );
}

export default function ArticlePage({ location }) {
  const { meta, overview, overviewError, state } = useLab();
  const { data, errors } = useArticleData(meta);

  const initialHash = (location?.hash || '').replace(/^#/, '');
  const [activeId, setActiveId] = useState(() =>
    CHAPTERS.some((c) => c.id === initialHash) ? initialHash : 'ch-files',
  );

  // Lightweight scroll-spy for the sticky contents rail.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const visible = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
          else visible.delete(entry.target.id);
        }
        if (visible.size) {
          const [topId] = [...visible.entries()].sort((a, b) => a[1] - b[1])[0];
          setActiveId(topId);
        }
      },
      { rootMargin: '-96px 0px -62% 0px', threshold: 0 },
    );
    CHAPTERS.forEach((c) => {
      const el = document.getElementById(c.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  const train = overview?.files?.train;
  const test = overview?.files?.test;
  const fnCost = Math.max(0, Number(state.costs?.fn) || 0);
  const fpCost = Math.max(0, Number(state.costs?.fp) || 0);

  const adv = data.drift?.adversarial;
  const merged = data.drift?.merged;
  const contract = data.eda?.categorical?.find((c) => c.feature === 'Contract Length');
  const monthly = contract?.rows?.find((r) => r.value === 'Monthly');

  const ratioMeta = (meta.engineered || []).filter((e) => e.kind === 'ratio');
  const binMeta = (meta.engineered || []).find((e) => e.kind === 'geometry' || e.id === 'bin_numeric');

  const runs = {
    raw: data.runRaw,
    ratios: data.runRatios,
    binsRaw: data.runBinsRaw,
    binsRatios: data.runBinsRatios,
  };

  const runsReady = !!(runs.raw && runs.ratios && runs.binsRaw && runs.binsRatios);

  const leaderboardRuns = useMemo(
    () =>
      MODEL_ORDER.map((id) => (id === 'logreg' ? data.runBinsRatios : data[`model_${id}`])).filter(Boolean),
    [data],
  );
  const allModelsLoaded = leaderboardRuns.length === MODEL_ORDER.length;
  const winnerInfo = useMemo(() => {
    const map = {};
    for (const id of MODEL_ORDER) {
      const run = id === 'logreg' ? data.runBinsRatios : data[`model_${id}`];
      if (run) map[runKey(RACE_CFG, id)] = run;
    }
    return pickWinner(RACE_CFG, map);
  }, [data]);
  const leader = allModelsLoaded ? winnerInfo?.winner : null;
  const runnerUp = allModelsLoaded ? winnerInfo?.runnerUp : null;

  // Chapter 08: cost curve on the pinned clean LogReg (ratios, no bins).
  const costInfo = useMemo(() => {
    const ev = data.evalNoBins;
    if (!ev) return null;
    const costed = ev.thresholdSweep.map((row) => ({ ...row, cost: row.fn * fnCost + row.fp * fpCost }));
    const at50 = costed.find((row) => Math.abs(row.t - 0.5) < 1e-6) || costed[0];
    const optimal = costed.reduce((best, row) => (row.cost < best.cost ? row : best), costed[0]);
    const maxF1 = costed.reduce((best, row) => (row.f1 > best.f1 ? row : best), costed[0]);
    const breakEven = fnCost + fpCost > 0 ? fpCost / (fnCost + fpCost) : 0.5;
    return { at50, optimal, maxF1, breakEven, rows: ev.holdout.rows };
  }, [data.evalNoBins, fnCost, fpCost]);

  const cleanM = data.evalCleanBins?.metricsAt05;
  const origM = data.evalOrig?.metricsAt05;
  const cleanCost = cleanM ? cleanM.fn * fnCost + cleanM.fp * fpCost : null;
  const origCost = origM ? origM.fn * fnCost + origM.fp * fpCost : null;
  const worstCal = useMemo(() => {
    const cal = data.evalOrig?.calibration;
    if (!cal?.length) return null;
    return [...cal].sort((a, b) => Math.abs(b.actualRate - b.meanPred) - Math.abs(a.actualRate - a.meanPred))[0];
  }, [data.evalOrig]);

  const pred = data.predict;
  const predContribs = pred?.contributions || [];
  const predMaxAbs = predContribs.reduce((m, c) => Math.max(m, Math.abs(c.delta)), 0.01);
  const predTop = [...predContribs].filter((c) => Math.abs(c.delta) > 0.001).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 2);

  const overviewLoading = !overview && !overviewError;
  const totalRows = train && test ? train.rows + test.rows : null;

  return (
    <div className="art-page">
      <header className="art-masthead">
        <div className="art-masthead-inner">
          <div className="art-masthead-kicker mono">
            <span>Field notes</span>
            <span className="art-masthead-dot" aria-hidden="true" />
            <span>first-person · working notebook</span>
          </div>
          <h1 className="art-masthead-title">
            I didn’t need a bigger model. <em>I needed to look at the data first.</em>
          </h1>
          <p className="art-masthead-lede">
            I’m not an ML expert. I’m someone trying things until the numbers stop arguing with me. This is the
            long version of what happened: raw features, a drift check I nearly skipped, ratios that barely moved
            the needle, bins that finally did, six models, one split that lied, a threshold that is really a
            business decision, and one customer scored end to end. Some of it failed. None of the numbers are
            hand-copied — every figure below is served from a precomputed run built from the two churn CSVs, and the
            Lab lets you rerun the choices interactively.
          </p>
          <div className="art-masthead-meta mono">
            <span>
              <BookOpen size={13} aria-hidden="true" /> {CHAPTERS.length} chapters
            </span>
            <span>
              <FlaskConical size={13} aria-hidden="true" /> every metric from the precomputed snapshot
            </span>
            {train && test ? (
              <span>
                training-master.csv + testing-master.csv = {int(totalRows)} rows
              </span>
            ) : null}
          </div>

          <div className="art-mast-stats" aria-label="Snapshot numbers from the two CSV files">
            <MastStat label="Training file" loading={overviewLoading} sub={train ? `${int(train.churn.churned)} churners` : 'loading snapshot…'}>
              {train ? (
                <>
                  {int(train.rows)} <small>rows</small>
                </>
              ) : null}
            </MastStat>
            <MastStat label="Test file" loading={overviewLoading} sub={test ? `${int(test.churn.churned)} churners` : 'loading snapshot…'}>
              {test ? (
                <>
                  {int(test.rows)} <small>rows</small>
                </>
              ) : null}
            </MastStat>
            <MastStat
              label="Churn rate · train → test"
              loading={overviewLoading}
              sub={train && test ? `${pp(test.churn.rate - train.churn.rate, 1)} between files` : 'comparing…'}
            >
              {train && test ? (
                <>
                  {pct(train.churn.rate)} <small>→ {pct(test.churn.rate)}</small>
                </>
              ) : null}
            </MastStat>
            <MastStat
              label="Adversarial AUC"
              loading={!adv && !errors.drift}
              sub={adv ? `${adv.folds.length} folds · ${int(adv.n)} rows` : errors.drift ? 'drift check unavailable' : 'asking if a model can tell the files apart…'}
            >
              {adv ? (
                <>
                  {fixed(adv.auc, 3)} <small>· 0.500 = same file</small>
                </>
              ) : errors.drift ? (
                '—'
              ) : null}
            </MastStat>
          </div>
          {overviewError && !overview ? <ArtError label="the CSV file summary" message={overviewError} /> : null}
        </div>
      </header>

      <div className="art-layout">
        <aside className="art-toc" aria-label="Article contents">
          <span className="art-toc-title mono">Contents</span>
          <nav className="art-toc-nav">
            {CHAPTERS.map((c) => (
              <a
                key={c.id}
                href={`/article#${c.id}`}
                className={cx('art-toc-link', activeId === c.id && 'is-active')}
                aria-current={activeId === c.id ? 'location' : undefined}
              >
                <span className="art-toc-num mono">{c.num}</span>
                <span>{c.short}</span>
              </a>
            ))}
          </nav>
          <div className="art-toc-foot">
            <span className="art-toc-foot-label mono">Want to poke at it?</span>
            <a href="/#lab-race" className="art-toc-cta">
              Run the Lab tests <ArrowRight size={13} aria-hidden="true" />
            </a>
          </div>
        </aside>

        <div className="art-body">
          {/* ============================================================ 01 */}
          <Chapter
            id="ch-files"
            num="01"
            kicker="The files"
            title="Two files, two different companies"
            lede="The first useful thing I did was stop calling them “train” and “test” in my head and look at them as two separate datasets that happened to arrive in one folder."
            active={activeId === 'ch-files'}
          >
            <p>
              I expected the usual chores: missing values, duplicates, weird types. What I found was cleaner than
              I deserved — and much stranger than I expected.
            </p>

            {!overview && !overviewError ? (
              <div className="art-file-grid">
                <ArtSkeleton block height={210} />
                <ArtSkeleton block height={210} />
              </div>
            ) : overview ? (
              <div className="art-file-grid">
                {[
                  { label: 'Training file', name: 'training-master.csv', file: train, tone: 'teal' },
                  { label: 'Test file', name: 'testing-master.csv', file: test, tone: 'amber' },
                ].map(({ label, name, file, tone }) =>
                  file ? (
                    <div key={name} className={cx('art-file-card glass-node', `is-${tone}`)}>
                      <div className="art-file-top">
                        <span className="art-file-label">{label}</span>
                        <code>{name}</code>
                      </div>
                      <div className="art-file-rows">
                        <b className="mono">{int(file.rows)}</b>
                        <span>rows · {int(file.cols)} columns</span>
                      </div>
                      <dl className="art-file-dl">
                        <div>
                          <dt>Churn rate</dt>
                          <dd className="mono">{pct(file.churn.rate)}</dd>
                        </div>
                        <div>
                          <dt>Churned</dt>
                          <dd className="mono">{int(file.churn.churned)}</dd>
                        </div>
                        <div>
                          <dt>Stayed</dt>
                          <dd className="mono">{int(file.churn.stayed)}</dd>
                        </div>
                        <div>
                          <dt>Blank rows</dt>
                          <dd className="mono">{int(file.blankRows)}</dd>
                        </div>
                        <div>
                          <dt>Missing cells</dt>
                          <dd className="mono">{int(file.missingTotal)}</dd>
                        </div>
                        <div>
                          <dt>Duplicate rows</dt>
                          <dd className="mono">{int(file.duplicateRows)}</dd>
                        </div>
                      </dl>
                    </div>
                  ) : null,
                )}
              </div>
            ) : null}

            {train && test ? (
              <>
                <p>
                  The training file churns at <b>{pct(train.churn.rate)}</b>. The test file churns at{' '}
                  <b>{pct(test.churn.rate)}</b>. That is a gap of{' '}
                  <b>{pp(Math.abs(test.churn.rate - train.churn.rate), 1)}</b> between two files that are supposed
                  to describe the same kind of customer. Across both files there are{' '}
                  <b>{int(train.rows + test.rows)}</b> rows, and I had not fitted a model yet.
                </p>
                <p>
                  Cleaning was almost boring: the training file has <b>{int(train.blankRows)}</b> blank row
                  {train.blankRows === 1 ? '' : 's'} and <b>{int(train.missingTotal)}</b> missing cells; the test
                  file has <b>{int(test.blankRows)}</b> blank rows and <b>{int(test.missingTotal)}</b> missing
                  cells. Duplicate rows: <b>{int(train.duplicateRows)}</b> in train, <b>{int(test.duplicateRows)}</b>{' '}
                  in test. Whatever was going to go wrong with this project was not going to be missing values.
                </p>
              </>
            ) : (
              <ArtSkeleton lines={3} />
            )}

            <div className="art-callout is-amber">
              <Lightbulb size={16} aria-hidden="true" />
              <div>
                <b>What I wrote in my notebook:</b> these are not two halves of one clean dataset. One is a
                training file with its own habits; the other is a separate test file. Before trusting any score
                across them, I needed to know how different they really were.
              </div>
            </div>
          </Chapter>

          {/* ============================================================ 02 */}
          <Chapter
            id="ch-drift"
            num="02"
            kicker="Drift"
            title="I checked whether the files even agree"
            lede="Plenty of people would just fit on one file and score the other. Before I did, I asked a sneakier question: can a model tell which file a row came from without ever seeing Churn?"
            active={activeId === 'ch-drift'}
          >
            <p>
              If the answer is “yes”, the two files differ in ways that have nothing to do with the label. Then
              any model trained on one and scored on the other is partly learning “which file is this?” instead
              of “will this customer churn?”. I built that classifier — target = which CSV the row came from — and
              let it cross-validate.
            </p>

            {adv && merged ? (
              <>
                <div className="art-stat-grid">
                  <div className="art-stat glass-node is-rose">
                    <span className="art-stat-label mono">Adversarial AUC</span>
                    <span className="art-stat-value mono">{fixed(adv.auc, 4)}</span>
                    <span className="art-stat-sub">
                      {adv.folds.length} folds: {adv.folds.map((v) => fixed(v, 3)).join(' / ')} · {int(adv.n)} rows
                    </span>
                  </div>
                  <div className="art-stat glass-node is-amber">
                    <span className="art-stat-label mono">Rows after merging both files</span>
                    <span className="art-stat-value mono">{int(merged.rows)}</span>
                    <span className="art-stat-sub">
                      {pct(merged.trainShare)} come from the training file · {pct(merged.testShare)} from test
                    </span>
                  </div>
                  <div className="art-stat glass-node is-violet">
                    <span className="art-stat-label mono">Monthly contract churn, merged</span>
                    <span className="art-stat-value mono">{pct(merged.monthly.merged)}</span>
                    <span className="art-stat-sub">
                      {int(merged.monthly.mergedN)} Monthly rows · train {pct(merged.monthly.train)} vs test{' '}
                      {pct(merged.monthly.test)}
                    </span>
                  </div>
                </div>

                <p>
                  A coin flip is 0.500. The file-detector scored <b>{fixed(adv.auc, 4)}</b>. So yes: a model can
                  tell the two files apart from the features alone, and it is not even close. The files do not
                  share one rulebook.
                </p>
                <p>
                  This is why the “merged” strategy is a trap. Concatenate the two files and re-split, and{' '}
                  <b>{pct(merged.trainShare)}</b> of your rows bring the training file’s rules with them. The
                  Monthly bucket is the clearest example: merged together, Monthly contracts churn at{' '}
                  <b>{pct(merged.monthly.merged)}</b> across {int(merged.monthly.mergedN)} rows. A random holdout
                  from that pile would look easy for exactly the wrong reason.
                </p>
              </>
            ) : errors.drift ? (
              <ArtError label="the drift check" message={errors.drift} />
            ) : (
              <ArtSkeleton lines={4} />
            )}

            <Figure caption="Churn rate by Contract Length in each file. Hover a bar to see how much of each file that contract type occupies — the category mix moved as well as the churn rate inside it.">
              <div className="art-chart-head">
                <h3>Contract Length is not the same feature in both files</h3>
              </div>
              <ContractDriftChart eda={data.eda} />
              {errors.eda && !data.eda ? <ArtError label="the EDA breakdown" message={errors.eda} /> : null}
            </Figure>

            {monthly ? (
              <p>
                Look at the Monthly bars. Monthly contracts are <b>{pct(monthly.trainShare)}</b> of the training
                file and <b>{pct(monthly.testShare)}</b> of the test file. In train, Monthly churns at{' '}
                <b>{pct(monthly.trainRate)}</b>; in test, <b>{pct(monthly.testRate)}</b>. So the bucket is bigger
                in test and its meaning changed. No wonder a model that learned “Monthly = churn” from train gets
                confused on test.
              </p>
            ) : !errors.eda ? (
              <p>
                Reading Contract Length from the two files <InlineSkel />
              </p>
            ) : null}

            <p>
              That was dead end number one: keeping the files as given, or worse, merging them. I needed one
              rulebook. So I switched strategies: train on <code>testing-master.csv</code> as a single cohort,
              hold out a stratified slice, and cross-validate on the rest. Fewer rows, but every row plays by the
              same rules.
            </p>
            {data.evalNoBins ? (
              <p>
                Concretely, that gave the clean-cohort model <b>{int(data.evalNoBins.dataset.trainRows)}</b>{' '}
                training rows and a <b>{int(data.evalNoBins.dataset.holdoutRows)}</b>-row holdout to be judged on
                — out of <b>{int(data.evalNoBins.dataset.totalRows)}</b> rows in the test file.
              </p>
            ) : !errors.evalNoBins ? (
              <ArtSkeleton lines={1} />
            ) : (
              <ArtError label="the clean-cohort split" message={errors.evalNoBins} />
            )}
          </Chapter>

          {/* ============================================================ 03 */}
          <Chapter
            id="ch-boundary"
            num="03"
            kicker="Shape of churn"
            title="Churn doesn’t move in straight lines"
            lede="With one rulebook chosen, I plotted churn rate against every raw column. I expected slopes — more late payments, more churn, roughly a straight line. I got ledges."
            active={activeId === 'ch-boundary'}
          >
            <p>
              Pick a column below and watch the train curve (solid green) against the test curve (dashed amber).
              Some features are noisy. A few are not gentle at all: they sit flat, then fall off a cliff. Toggle{' '}
              <b>Support Calls</b>, <b>Payment Delay</b> and <b>Contract Length</b> first.
            </p>

            <div className="art-interactive glass-node">
              <FeatureShapeExplorer eda={data.eda} chartHeight={280} />
              {errors.eda && !data.eda ? <ArtError label="the EDA curves" message={errors.eda} /> : null}
            </div>

            <p>
              Those ledges are the whole story of the next two chapters. Churn here is not “a bit more of X means
              a bit more churn”. It is “fine, fine, fine, then a cliff”. A linear model draws one straight line
              through all of it, so it either underestimates the cliff or overestimates the flat part. That is
              bias, not bad luck.
            </p>

            <h3 className="art-subhead">The training file’s favourite rules</h3>
            <p>
              The EDA also listed the simple rules the training file loves. I checked each one against the test
              file. Read each row across: where the train and test numbers sit far apart, the training file was
              teaching a rule that did not travel.
            </p>
            <RulesTable rules={data.eda?.rules} />
            {errors.eda && !data.eda ? <ArtError label="the EDA rules" message={errors.eda} /> : null}
            <p>
              This is also why I stopped asking “which feature is most important?” and started asking “what shape
              does this feature have, and can my model represent it?”. Importance without shape is just a
              leaderboard for the wrong question.
            </p>
          </Chapter>

          {/* ============================================================ 04 */}
          <Chapter
            id="ch-ratios"
            num="04"
            kicker="The first fix I tried"
            title="I tried ratios next"
            lede="Before changing the model, I did what felt like real feature engineering. If Total Spend ignores how long someone has been around, divide by tenure. If Support Calls ignores loyalty, divide by tenure. If Payment Delay ignores how much someone uses the product, divide by usage."
            active={activeId === 'ch-ratios'}
          >
            <div className="art-ratio-grid">
              {ratioMeta.map((r) => (
                <div key={r.id} className="art-ratio-card glass-node">
                  <span className="art-ratio-tag mono">{r.label}</span>
                  <code>{r.name}</code>
                  <span className="art-ratio-formula mono">{r.formula}</span>
                  <p>{r.hypothesis}</p>
                </div>
              ))}
            </div>

            <p>
              These felt smart. They are also the kind of feature an interviewer nods at. So I ran the same
              logistic regression on the clean cohort with cross-validation, once with the raw columns and once
              with the {ratioMeta.length} ratios added, and waited for the jump.
            </p>

            <Figure caption="Same LogReg, same clean cohort, same cross-validation. Bars are 5-fold mean ROC-AUC (axis starts at 0.85 so the differences are visible); ± is the fold-to-fold standard deviation.">
              <div className="art-chart-head">
                <h3>LogReg feature experiments: raw vs ratios</h3>
              </div>
              <FeatureRunsChart runs={runs} only={['raw', 'ratios']} />
            </Figure>

            {runsReady ? (
              <>
                <p>
                  The move was real, and small. AUC went from{' '}
                  <b>
                    {fixed(runs.raw.metrics.roc_auc.mean, 4)} ± {fixed(runs.raw.metrics.roc_auc.std, 4)}
                  </b>{' '}
                  with raw features to{' '}
                  <b>
                    {fixed(runs.ratios.metrics.roc_auc.mean, 4)} ± {fixed(runs.ratios.metrics.roc_auc.std, 4)}
                  </b>{' '}
                  with the ratios — a change of{' '}
                  <b>{signed(runs.ratios.metrics.roc_auc.mean - runs.raw.metrics.roc_auc.mean, 4)}</b>. Helpful?
                  Technically. The leap I had been promised by my own imagination? Not even close.
                </p>
                <p>
                  Meanwhile, look at what happened when I binned the raw numeric columns without adding a single
                  ratio: AUC reached <b>{fixed(runs.binsRaw.metrics.roc_auc.mean, 4)}</b> (
                  <b>{signed(runs.binsRaw.metrics.roc_auc.mean - runs.raw.metrics.roc_auc.mean, 4)}</b> over raw).
                  Adding ratios on top of bins reached{' '}
                  <b>{fixed(runs.binsRatios.metrics.roc_auc.mean, 4)}</b>. I had been polishing the features while
                  the real problem was the shape of the boundary.
                </p>
              </>
            ) : errors.runRaw || errors.runRatios ? (
              <ArtError label="the feature experiments" message={errors.runRaw || errors.runRatios} />
            ) : (
              <ArtSkeleton lines={3} />
            )}

            {data.evalNoBins ? (
              <p>
                On the untouched clean holdout at the 0.50 default, the ratios-only LogReg scored ROC-AUC{' '}
                <b>{fixed(data.evalNoBins.metricsAt05.roc_auc, 4)}</b>, F1{' '}
                <b>{pct(data.evalNoBins.metricsAt05.f1, 1)}</b>, recall{' '}
                <b>{pct(data.evalNoBins.metricsAt05.recall, 1)}</b> and precision{' '}
                <b>{pct(data.evalNoBins.metricsAt05.precision, 1)}</b>. Solid. Not the thing that was going to
                make this model useful.
              </p>
            ) : !errors.evalNoBins ? (
              <ArtSkeleton lines={2} />
            ) : null}

            <div className="art-callout is-slate">
              <Lightbulb size={16} aria-hidden="true" />
              <div>
                <b>Dead end I’m keeping in the story:</b> ratios were not useless — they cost nothing and helped a
                little — but they did not change the geometry. A straight-line model still had to draw a straight
                line through cliffs.
              </div>
            </div>
          </Chapter>

          {/* ============================================================ 05 */}
          <Chapter
            id="ch-bins"
            num="05"
            kicker="The fix that worked"
            title="The fix was geometry, not a fancier model"
            lede="I stopped hunting for more columns and changed what the linear model was allowed to see: cut each numeric column into buckets and let each bucket get its own weight."
            active={activeId === 'ch-bins'}
          >
            <p>
              The engine calls this “threshold bins”. Mechanically it is a piecewise step: instead of one slope
              per numeric column, every quantile bucket becomes its own indicator. The linear model is still
              linear — it just has step-shaped inputs now, so “Support Calls at 5 or more” can have a different
              weight from “Support Calls at 2”.
            </p>

            {binMeta ? (
              <div className="art-callout is-teal">
                <FlaskConical size={16} aria-hidden="true" />
                <div>
                  <b>{binMeta.label}.</b> <code>{binMeta.formula}</code>
                  <br />
                  {binMeta.hypothesis}
                </div>
              </div>
            ) : null}

            <Figure caption="All four LogReg runs on the clean cohort, 5-fold cross-validation. Same model, same split — only the features fed in changed. Deltas are measured against raw features.">
              <div className="art-chart-head">
                <h3>Same LogReg, four different views of the data</h3>
              </div>
              <FeatureRunsChart runs={runs} />
            </Figure>

            {runsReady ? (
              <p>
                Put side by side: raw <b>{fixed(runs.raw.metrics.roc_auc.mean, 4)}</b> → ratios{' '}
                <b>{fixed(runs.ratios.metrics.roc_auc.mean, 4)}</b> → raw + bins{' '}
                <b>{fixed(runs.binsRaw.metrics.roc_auc.mean, 4)}</b> → ratios + bins{' '}
                <b>{fixed(runs.binsRatios.metrics.roc_auc.mean, 4)}</b>. The bins did the heavy lifting; the
                ratios added a final nudge on top. The best run is{' '}
                <b>{signed(runs.binsRatios.metrics.roc_auc.mean - runs.raw.metrics.roc_auc.mean, 4)}</b> AUC over
                raw features, with a fold-to-fold spread of only{' '}
                <b>± {fixed(runs.binsRatios.metrics.roc_auc.std, 4)}</b>.
              </p>
            ) : (
              <ArtSkeleton lines={2} />
            )}

            {data.evalNoBins && data.evalCleanBins ? (
              <p>
                On the untouched clean holdout at the 0.50 cut-off, the same LogReg moved from ROC-AUC{' '}
                <b>{fixed(data.evalNoBins.metricsAt05.roc_auc, 5)}</b> and F1{' '}
                <b>{pct(data.evalNoBins.metricsAt05.f1, 2)}</b> (ratios, no bins) to ROC-AUC{' '}
                <b>{fixed(data.evalCleanBins.metricsAt05.roc_auc, 5)}</b> and F1{' '}
                <b>{pct(data.evalCleanBins.metricsAt05.f1, 2)}</b> (ratios + bins). Precision rose from{' '}
                <b>{pct(data.evalNoBins.metricsAt05.precision, 2)}</b> to{' '}
                <b>{pct(data.evalCleanBins.metricsAt05.precision, 2)}</b> and recall from{' '}
                <b>{pct(data.evalNoBins.metricsAt05.recall, 2)}</b> to{' '}
                <b>{pct(data.evalCleanBins.metricsAt05.recall, 2)}</b>.
              </p>
            ) : !errors.evalNoBins && !errors.evalCleanBins ? (
              <ArtSkeleton lines={2} />
            ) : null}

            <p>
              One caveat I kept repeating to myself: bins are mainly a gift to the linear model. Trees already
              split on thresholds natively — they can ask “Support Calls ≥ 5?” without being told to. So bins are
              not magic dust you sprinkle on every model; they are a geometry repair for a model that draws
              straight lines. That is why the Lab race lets you toggle them and watch what happens per model.
            </p>
            <p>
              <a className="lab-text-link" href="/#lab-race">
                Toggle the bins yourself in Test 01 <ArrowRight size={13} aria-hidden="true" />
              </a>
            </p>
          </Chapter>

          {/* ============================================================ 06 */}
          <Chapter
            id="ch-models"
            num="06"
            kicker="The race"
            title="Then I raced six models"
            lede="Once the linear model had a fair shot, I lined up six candidates on the same clean cohort, the same ratios and bins, and the same cross-validation. No hand-waving — just scores and the cost of shipping each one."
            active={activeId === 'ch-models'}
          >
            <p>
              The rule I used to pick a winner was decided before I saw the table: highest mean cross-validation
              ROC-AUC first; if two models tie at five decimal places, the lower single-row latency wins, then the
              smaller artifact on disk. Fast and tiny are not vanity metrics when the model has to sit behind an
              API.
            </p>

            <Figure caption="5-fold cross-validation ROC-AUC for all six models on clean cohort + 3 ratios + bins. The axis starts at 0.85; hover a bar for F1, latency, artifact size and the train−CV gap.">
              <div className="art-chart-head">
                <h3>The leaderboard: ROC-AUC on the clean cohort</h3>
              </div>
              <ModelRaceChart models={leaderboardRuns} />
              {leaderboardRuns.length > 0 && leaderboardRuns.length < MODEL_ORDER.length ? (
                <p className="art-chart-note">
                  Loading {MODEL_ORDER.length - leaderboardRuns.length} of {MODEL_ORDER.length} stored race runs
                  from the API…
                </p>
              ) : null}
            </Figure>

            <div className="art-table-wrap">
              <table className="art-table art-leader-table">
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col" className="num">CV ROC-AUC</th>
                    <th scope="col" className="num">F1</th>
                    <th scope="col" className="num">Recall</th>
                    <th scope="col" className="num">Precision</th>
                    <th scope="col" className="num">Latency</th>
                    <th scope="col" className="num">Artifact</th>
                    <th scope="col" className="num">Train − CV</th>
                  </tr>
                </thead>
                <tbody>
                  {MODEL_ORDER.map((id) => {
                    const run = id === 'logreg' ? data.runBinsRatios : data[`model_${id}`];
                    if (!run) {
                      return (
                        <tr key={id}>
                          <td colSpan={8}>
                            <span className="site-shimmer art-table-shimmer" aria-hidden="true" />
                          </td>
                        </tr>
                      );
                    }
                    const isWinner = !!leader && leader.model.id === id;
                    const auc = run.metrics.roc_auc;
                    return (
                      <tr key={id} className={cx(isWinner && 'is-winner')}>
                        <th scope="row">
                          <span className="art-leader-model">
                            <b>{run.model.short}</b>
                            {isWinner ? (
                              <span className="art-winner-tag mono">winner</span>
                            ) : null}
                          </span>
                          <small>
                            {run.model.name} · {run.model.family}
                          </small>
                        </th>
                        <td className="num mono">
                          <b>{fixed(auc.mean, 4)}</b> <small>± {fixed(auc.std, 4)}</small>
                        </td>
                        <td className="num mono">{pct(run.metrics.f1.mean, 1)}</td>
                        <td className="num mono">{pct(run.metrics.recall.mean, 1)}</td>
                        <td className="num mono">{pct(run.metrics.precision.mean, 1)}</td>
                        <td className="num mono">{ms(run.latencyMs)}</td>
                        <td className="num mono">{kbSize(run.artifactKB)}</td>
                        <td className="num mono">{fixed(run.overfitGap, 4)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {leader && runnerUp ? (
              <>
                <p>
                  <b>{leader.model.name}</b> takes the top spot with mean ROC-AUC{' '}
                  <b>
                    {fixed(leader.metrics.roc_auc.mean, 4)} ± {fixed(leader.metrics.roc_auc.std, 4)}
                  </b>{' '}
                  and F1 <b>{pct(leader.metrics.f1.mean, 1)}</b>. It is not a solo winner.{' '}
                  {round5(leader.metrics.roc_auc.mean) === round5(runnerUp.metrics.roc_auc.mean) ? (
                    <>
                      {' '}
                      <b>{runnerUp.model.name}</b> matches it at{' '}
                      <b>{fixed(runnerUp.metrics.roc_auc.mean, 4)}</b>, so the tie-break decides: lower latency
                      first, then a smaller artifact. {leader.model.short} scores a single row in{' '}
                      <b>{ms(leader.latencyMs)}</b> with a <b>{kbSize(leader.artifactKB)}</b> artifact, versus{' '}
                      <b>{ms(runnerUp.latencyMs)}</b> and <b>{kbSize(runnerUp.artifactKB)}</b> for{' '}
                      {runnerUp.model.short}.
                    </>
                  ) : (
                    <>
                      {' '}
                      Runner-up is <b>{runnerUp.model.name}</b> at{' '}
                      <b>{fixed(runnerUp.metrics.roc_auc.mean, 4)}</b>.
                    </>
                  )}
                </p>
                <p>
                  The spread across the table is wide at the bottom. {data.model_gaussian_nb?.model?.name}{' '}
                  trails at AUC <b>{fixed(data.model_gaussian_nb?.metrics?.roc_auc?.mean, 4)}</b>; the single
                  decision tree reaches <b>{fixed(data.model_decision_tree?.metrics?.roc_auc?.mean, 4)}</b>;
                  LogReg with bins sits at <b>{fixed(data.runBinsRatios?.metrics?.roc_auc?.mean, 4)}</b>; Random
                  Forest climbs to <b>{fixed(data.model_random_forest?.metrics?.roc_auc?.mean, 4)}</b> — but look
                  at its artifact column: <b>{kbSize(data.model_random_forest?.artifactKB)}</b> on disk, versus{' '}
                  <b>{kbSize(data.runBinsRatios?.artifactKB)}</b> for LogReg. High AUC is not free.
                </p>
              </>
            ) : errors.model_hist_gb || errors.runBinsRatios ? (
              <ArtError label="the model race" message={errors.model_hist_gb || errors.runBinsRatios} />
            ) : (
              <ArtSkeleton lines={3} />
            )}

            <div className="art-callout is-amber">
              <Lightbulb size={16} aria-hidden="true" />
              <div>
                <b>The uncomfortable part:</b> AUCs this high on the clean cohort do not mean churn is solved in
                production. They mean this cohort is clean and its rules are learnable. The next chapter is about
                the holdout that brought me back to earth.
              </div>
            </div>
          </Chapter>

          {/* ============================================================ 07 */}
          <Chapter
            id="ch-mistakes"
            num="07"
            kicker="The mistake"
            title="The split that lied to me"
            lede="The first serious evaluation I ran felt like the “honest benchmark”: fit on training-master, score testing-master untouched. Then I looked at precision — and at what the probabilities actually meant."
            active={activeId === 'ch-mistakes'}
          >
            <p>
              On paper this split is exactly what a textbook asks for: one file to learn from, a second file the
              model has never seen. Same model as the clean cohort — LogReg with ratios and bins — same 0.50
              cut-off. Here is what the two scorecards looked like side by side.
            </p>

            <Figure caption="LogReg with the 3 ratios + bins, scored at the default 0.50 threshold. Clean cohort: held-out slice of testing-master. Original split: trained on training-master, evaluated on testing-master.">
              <div className="art-chart-head">
                <h3>Clean cohort holdout vs original split</h3>
              </div>
              <PairedSplitChart clean={data.evalCleanBins} orig={data.evalOrig} />
              {errors.evalCleanBins || errors.evalOrig ? (
                <ArtError label="the split comparison" message={errors.evalCleanBins || errors.evalOrig} />
              ) : null}
            </Figure>

            {cleanM && origM && data.runOrig && data.runBinsRatios && data.evalCleanBins && data.evalOrig ? (
              <>
                <p>
                  On the original split, LogReg reached train ROC-AUC{' '}
                  <b>{fixed(data.runOrig.trainMetrics.roc_auc, 4)}</b> and then dropped to{' '}
                  <b>{fixed(origM.roc_auc, 4)}</b> on the test file — a train-to-holdout gap of{' '}
                  <b>{fixed(data.runOrig.overfitGap, 4)}</b>. The clean-cohort LogReg recorded{' '}
                  <b>{fixed(data.runBinsRatios.trainMetrics.roc_auc, 4)}</b> in training and{' '}
                  <b>{fixed(cleanM.roc_auc, 4)}</b> on its holdout, a gap of{' '}
                  <b>{fixed(data.runBinsRatios.overfitGap, 4)}</b>. Same model, wildly different stories.
                </p>
                <p>
                  Recall on the original split looks wonderful: <b>{pct(origM.recall, 1)}</b>, catching{' '}
                  <b>{int(origM.tp)}</b> of <b>{int(origM.tp + origM.fn)}</b> real churners. But it flagged{' '}
                  <b>{int(origM.tp + origM.fp)}</b> of <b>{int(data.evalOrig.holdout.rows)}</b> test rows, and{' '}
                  <b>{int(origM.fp)}</b> of those flags were false alarms. Precision:{' '}
                  <b>{pct(origM.precision, 1)}</b>. On the clean holdout at the same 0.50 cut-off, precision was{' '}
                  <b>{pct(cleanM.precision, 1)}</b> with <b>{int(cleanM.fp)}</b> false alarms and recall{' '}
                  <b>{pct(cleanM.recall, 1)}</b>.
                </p>
                <p>
                  Then I priced it with the mistake costs currently set in the Lab:{' '}
                  <b>{moneyFull(fnCost)}</b> per missed churner and <b>{moneyFull(fpCost)}</b> per wasted offer. On
                  the original split, the 0.50 bill came to <b>{money(origCost)}</b> on the test file (
                  <b>{money(origCost / data.evalOrig.holdout.rows)}</b> per customer). On the clean holdout it was{' '}
                  <b>{money(cleanCost)}</b> (<b>{money(cleanCost / data.evalCleanBins.holdout.rows)}</b> per
                  customer).
                </p>
              </>
            ) : errors.evalOrig || errors.evalCleanBins ? null : (
              <ArtSkeleton lines={4} />
            )}

            <h3 className="art-subhead">The probabilities were confidently wrong</h3>
            <p>
              High recall with half the alarms wasted is bad enough. The calibration table made it worse: the
              original-split model was not just uncertain, it was sure of the wrong thing.
            </p>
            {worstCal ? (
              <p>
                The worst decile was decile <b>{worstCal.decile}</b>: mean predicted risk{' '}
                <b>{pct(worstCal.meanPred, 1)}</b>, actual churn <b>{pct(worstCal.actualRate, 1)}</b> — off by{' '}
                <b>{pp(worstCal.actualRate - worstCal.meanPred, 1)}</b>. When a model is that sure and that wrong,
                any cost curve built on its probabilities is fiction.
              </p>
            ) : (
              <ArtSkeleton lines={1} />
            )}
            <DecileTable evaluation={data.evalOrig} />
            {errors.evalOrig && !data.evalOrig ? (
              <ArtError label="the calibration deciles" message={errors.evalOrig} />
            ) : null}

            <p>
              What I changed: I refused to train and test on two different rulebooks. The clean-cohort split is
              not “the truth” either — it just gives every row the same rules, so the holdout is measuring the
              model instead of measuring drift. The original split stays in the story as the reason I no longer
              trust a good-looking recall number on its own.
            </p>
          </Chapter>

          {/* ============================================================ 08 */}
          <Chapter
            id="ch-threshold"
            num="08"
            kicker="Threshold & cost"
            title="A probability is not a decision"
            lede="A model outputs a risk score for every customer. Someone still has to choose who gets a retention offer — and that choice is a threshold, priced by two mistakes that rarely cost the same."
            active={activeId === 'ch-threshold'}
          >
            <p>
              The Lab’s cost test is pinned to the clean-cohort LogReg with the {ratioMeta.length} ratios and no
              bins, so I used that model here. It is the same one I start the Lab with: fast, tiny, transparent,
              and well behaved enough that its probabilities mean something.
            </p>

            {costInfo && data.evalNoBins ? (
              <>
                <p>
                  With a missed churner costing <b>{moneyFull(fnCost)}</b> and a wasted offer{' '}
                  <b>{moneyFull(fpCost)}</b>, the break-even risk is{' '}
                  <b>
                    {moneyFull(fpCost)} ÷ ({moneyFull(fnCost)} + {moneyFull(fpCost)}) = {pct(costInfo.breakEven, 1)}
                  </b>
                  . If scores were perfectly calibrated, flagging anyone above that risk would be cheaper than
                  skipping them. Real models are never perfectly calibrated, so the expected-cost curve does the
                  actual choosing.
                </p>
                <p>
                  At the arbitrary 0.50 default, the bill on the {int(costInfo.rows)}-row holdout is{' '}
                  <b>{money(costInfo.at50.cost)}</b>. The minimum of the curve sits at threshold{' '}
                  <b>{costInfo.optimal.t.toFixed(2)}</b>, costing <b>{money(costInfo.optimal.cost)}</b> —{' '}
                  <b>{money(costInfo.at50.cost - costInfo.optimal.cost)}</b> cheaper. At that cut-off recall is{' '}
                  <b>{pct(costInfo.optimal.recall, 1)}</b> (versus {pct(costInfo.at50.recall, 1)} at 0.50) and
                  precision is <b>{pct(costInfo.optimal.precision, 1)}</b> (versus {pct(costInfo.at50.precision, 1)}
                  ). Max-F1 would choose a different threshold, <b>{costInfo.maxF1.t.toFixed(2)}</b>, because F1
                  treats both mistakes as equally bad — a modelling convention, not a business fact.
                </p>

                <div className="art-two-col">
                  <Figure caption="Calibration of the clean LogReg (ratios, no bins) on the holdout. Points close to the dashed diagonal mean predicted risk matches observed churn.">
                    <div className="art-chart-head">
                      <h3>Are the probabilities honest?</h3>
                    </div>
                    <CalibrationChart calibration={data.evalNoBins.calibration} />
                  </Figure>
                  <Figure caption={`Expected cost = false negatives × ${moneyFull(fnCost)} + false positives × ${moneyFull(fpCost)} across the untouched holdout.`}>
                    <div className="art-chart-head">
                      <h3>The expected-cost curve</h3>
                    </div>
                    <ArticleCostCurve evaluation={data.evalNoBins} fnCost={fnCost} fpCost={fpCost} />
                  </Figure>
                </div>
              </>
            ) : errors.evalNoBins ? (
              <ArtError label="the cost evaluation" message={errors.evalNoBins} />
            ) : (
              <ArtSkeleton lines={4} />
            )}

            <p>
              Nothing about the model changed when the threshold moved. The model did not get better or worse.
              The decision did. And when the business’s costs change — a cheaper retention perk, a price rise
              that makes a lost customer hurt more — the cheapest cut-off moves with them. That is why I keep the
              threshold slider next to the cost inputs instead of hiding 0.50 in a config file.
            </p>
            <p>
              <a className="lab-text-link" href="/#lab-cost">
                Change the costs in Test 02 and watch the minimum move <ArrowRight size={13} aria-hidden="true" />
              </a>
            </p>
          </Chapter>

          {/* ============================================================ 09 */}
          <Chapter
            id="ch-one-customer"
            num="09"
            kicker="One row, end to end"
            title="One customer, scored end to end"
            lede="Numbers on a holdout are abstract. To make sure the whole chain meant something, I sent one synthetic customer through the saved pipeline — the at-risk preset from the Lab — and asked it to explain itself."
            active={activeId === 'ch-one-customer'}
          >
            <p>
              Same setup as the Lab predictor: clean cohort, {ratioMeta.length} ratios, no bins, logistic
              regression. The backend engineers the ratios, scores the row, and then re-scores it once per raw
              column with that column swapped for a typical customer’s value. The difference is the bar you see
              next to each field.
            </p>

            {pred ? (
              <>
                <div className="art-profile-grid" aria-label="This customer's raw fields">
                  {PROFILE_FIELDS.map((f) => {
                    const c = pred.contributions.find((x) => x.feature === f);
                    const v = c?.value;
                    return (
                      <div className="art-profile-item" key={f}>
                        <span className="art-profile-label mono">{f}</span>
                        <span className="art-profile-value mono">
                          {typeof v === 'string' ? v : Number.isFinite(Number(v)) ? fixed(v, 0) : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="art-predict-card glass-node">
                  <div className="art-predict-headline">
                    <span className="art-predict-label mono">Scored churn risk</span>
                    <span className="art-predict-big mono">{pct(pred.probability, 1)}</span>
                    <div className="art-predict-verdicts">
                      <span className={cx('art-verdict', pred.flagged ? 'is-flagged' : 'is-clear')}>
                        {pred.flagged ? 'Flagged' : 'Not flagged'} · threshold {pred.threshold.toFixed(2)}
                      </span>
                      <span className="art-predict-base">
                        typical customer baseline <b className="mono">{pct(pred.baselineProbability, 1)}</b>
                      </span>
                    </div>
                  </div>
                  <div className="art-predict-side">
                    <span className="art-predict-side-label mono">
                      {pred.model?.name} · one row scored by the saved pipeline
                    </span>
                    <p>
                      {pred.flagged
                        ? 'At a 0.50 cut-off this customer is over the line — a retention offer would go out.'
                        : 'At a 0.50 cut-off this customer stays under the line — no offer would go out.'}{' '}
                      {predTop.length ? (
                        <>
                          The biggest tugs versus a typical customer:{' '}
                          {predTop.map((c, i) => (
                            <span key={c.feature}>
                              {i > 0 ? ' and ' : ''}
                              <b>{c.feature}</b> ({pp(c.delta, 1)})
                            </span>
                          ))}
                          .
                        </>
                      ) : (
                        'No single field pushes risk far from the baseline.'
                      )}
                    </p>
                  </div>
                </div>

                <h3 className="art-subhead">What moved the score</h3>
                <p>
                  Each row replaces one field with the typical customer’s value (median for numbers, most common
                  category for strings), holds everything else fixed and re-scores. Positive bars raise risk;
                  negative bars lower it. These are what-if sensitivities, not proof of cause.
                </p>
                <div className="art-contrib-list">
                  {pred.contributions.map((c) => {
                    const positive = c.delta >= 0;
                    const width = Math.max(2.5, (Math.abs(c.delta) / predMaxAbs) * 50);
                    return (
                      <div className="art-contrib-row" key={c.feature}>
                        <span className="art-contrib-name">{c.feature}</span>
                        <span className="art-contrib-vals mono">
                          {typeof c.reference === 'string' ? c.reference : fixed(c.reference, 0)}
                          <ArrowRight size={10} aria-hidden="true" />
                          <b>{typeof c.value === 'string' ? c.value : fixed(c.value, 0)}</b>
                        </span>
                        <span className="art-contrib-track" aria-hidden="true">
                          <span className="art-contrib-center" />
                          <span
                            className={cx('art-contrib-fill', positive ? 'is-pos' : 'is-neg')}
                            style={{
                              width: `${width}%`,
                              left: positive ? '50%' : `${50 - width}%`,
                            }}
                          />
                        </span>
                        <span className={cx('art-contrib-delta mono', positive ? 'is-pos' : 'is-neg')}>
                          {pp(c.delta, 1)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p>
                  This is the part that makes the model usable to a human: not just a percentage, but which fields
                  pushed it up or down and by how much. It is also a good way to catch nonsense — if the story
                  does not match what you know about the customer, something upstream is wrong.
                </p>
              </>
            ) : errors.predict ? (
              <ArtError label="the prediction" message={errors.predict} />
            ) : (
              <ArtSkeleton lines={5} />
            )}

            <p>
              <a className="lab-text-link" href="/#lab-predict">
                Change the fields yourself in Test 03 <ArrowRight size={13} aria-hidden="true" />
              </a>
            </p>
          </Chapter>

          {/* ============================================================ 10 */}
          <Chapter
            id="ch-differently"
            num="10"
            kicker="Hindsight"
            title="What I’d do differently"
            lede="I got there, but not in a straight line. If I started the same task tomorrow, this is the order I would follow — and the habits I would keep."
            active={activeId === 'ch-differently'}
          >
            <ol className="art-lessons">
              <li>
                <b>Check whether the files agree before modelling anything.</b> The drift check and a single
                category breakdown saved me from weeks of hallucinated progress. If a classifier can tell your
                “train” and “test” apart, stop and deal with that first.
              </li>
              <li>
                <b>Pick one rulebook and be honest about what it costs.</b> The clean cohort is not “the truth”;
                it is a consistent rulebook with fewer rows. That trade is worth it when the alternative is a
                holdout measuring drift instead of skill.
              </li>
              <li>
                <b>Look at the shape of each feature before engineering anything.</b> Plot churn rate against
                every raw column and ask “slope or cliff?”. Cliffs need bins or trees; ratios are seasoning, not
                the meal.
              </li>
              <li>
                <b>Fix geometry before reaching for a bigger model.</b> Ratios barely moved AUC; bins moved it a
                lot. The cheapest win was changing what the linear model was allowed to see.
              </li>
              <li>
                <b>Race on cross-validation, but judge on mistakes and cost.</b> A leaderboard of AUCs is a start,
                not an answer. A holdout on a different rulebook flatters recall and hides waste.
              </li>
              <li>
                <b>Never treat 0.50 as a decision.</b> Price a missed churner and a wasted offer with the people
                who pay for them, then read the cost curve. Max-F1 is a convention; your P&amp;L is not.
              </li>
              <li>
                <b>Keep the explanation honest.</b> A model that says “almost certainly” every time is not useful
                even when it scores well. A calibrated score plus a few clear what-if sensitivities goes much
                further with whoever has to act on it.
              </li>
            </ol>

            <div className="art-cta glass-node">
              <div>
                <h3>Go break my choices.</h3>
                <p>
                  Everything in this article is wired to the same API as the Lab. Change the setup, move the costs,
                  switch the model, type in a different customer — the stored results and curves update as you go.
                </p>
              </div>
              <div className="art-cta-actions">
                <a className="lab-btn primary big" href="/">
                  Open the Lab <ArrowRight size={15} aria-hidden="true" />
                </a>
                <a className="lab-btn ghost big" href="/#lab-race">
                  Race the models
                </a>
              </div>
            </div>

            <p className="art-signoff mono">
              <CheckCircle2 size={14} aria-hidden="true" /> End of field notes · every number above comes from the
              precomputed run generated from training-master.csv and testing-master.csv.
            </p>
          </Chapter>
        </div>
      </div>
    </div>
  );
}
