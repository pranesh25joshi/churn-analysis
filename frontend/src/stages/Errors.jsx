import { useEffect, useMemo, useState } from 'react';
import {
  Microscope,
  TriangleAlert,
  Target,
  Search,
  Users,
  ArrowRight,
  Info,
  Siren,
  BellRing,
  Copy,
  Braces,
} from 'lucide-react';
import { api } from '../api.js';
import { useLab, navigateTo } from '../state.jsx';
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
  Spinner,
} from '../components/ui.jsx';
import {
  Term,
  HoverPreview,
  Disclosure,
  CopyButton,
  HoverTile,
  toast,
} from '../components/interactive.jsx';
import { pct, fixed, int, cx, signed } from '../lib/format.js';

const GROUP_META = {
  tp: { label: 'True positives', plain: 'Caught churners', tone: 'teal' },
  fn: { label: 'False negatives', plain: 'Missed churners', tone: 'amber' },
  fp: { label: 'False positives', plain: 'False alarms', tone: 'blue' },
  tn: { label: 'True negatives', plain: 'Correctly left alone', tone: 'slate' },
};

const GROUP_ORDER = ['tp', 'fn', 'fp', 'tn'];

const NUMERIC_COLS = [
  'Age',
  'Tenure',
  'Usage Frequency',
  'Support Calls',
  'Payment Delay',
  'Total Spend',
  'Last Interaction',
];

function defaultModelFor(state, sig, strategy, winnerInfo) {
  const remembered = state.inspectModels[sig];
  if (remembered) return remembered;
  if (strategy === 'clean_cohort') return 'logreg';
  return winnerInfo?.winner?.model?.id || 'hist_gb';
}

function ErrorRowPreview({ row, kind }) {
  const tone = kind === 'fn' ? 'amber' : 'blue';
  return (
    <div className="cp-card">
      <div className="cp-title">
        Holdout row #{row.row} · {kind === 'fn' ? 'missed churner' : 'false alarm'}
      </div>
      <div className="cp-row">
        <span>Actual outcome</span>
        <b>{row.actual === 1 ? 'Churned' : 'Stayed'}</b>
      </div>
      <div className="cp-row">
        <span>Model probability</span>
        <b className="mono">{pct(row.probability, 2)}</b>
      </div>
      <div className="cp-row">
        <span>Support Calls · Payment Delay</span>
        <b className="mono">
          {fixed(row['Support Calls'], 0)} · {fixed(row['Payment Delay'], 0)} d
        </b>
      </div>
      <div className="cp-row">
        <span>Tenure · Usage</span>
        <b className="mono">
          {fixed(row.Tenure, 0)} mo · {fixed(row['Usage Frequency'], 0)}
        </b>
      </div>
      <div className="cp-row">
        <span>Plan</span>
        <b>
          {row['Contract Length']} · {row['Subscription Type']}
        </b>
      </div>
      <div className={cx('cp-foot', `tone-${tone}`)}>
        {kind === 'fn'
          ? 'The model was confident this customer would stay — and they left.'
          : 'The model saw risk that was not there. An offer would be wasted here.'}
      </div>
    </div>
  );
}

export default function Errors() {
  const { meta, settings, state, sig, winnerInfo, currentRuns, setInspectModel } = useLab();
  const [evalData, setEvalData] = useState(null);
  const [error, setError] = useState(null);
  const [loadingModel, setLoadingModel] = useState(null);
  const [tab, setTab] = useState('fn');
  const [metric, setMetric] = useState('roc_auc');
  const [nonce, setNonce] = useState(0);

  const models = meta.arenaModels;
  const selected = defaultModelFor(state, sig, settings.strategy, winnerInfo);
  const winnerId = winnerInfo?.winner?.model?.id;
  const hasArenaWinner = !!winnerId;
  const modelMeta = models.find((m) => m.id === selected) || models[0];

  useEffect(() => {
    let cancelled = false;
    if (selected === loadingModel && evalData && evalData.model?.id === selected && evalData._sig === sig) {
      return undefined;
    }
    setError(null);
    setLoadingModel(selected);
    const started = Date.now();
    api
      .evaluate(settings, selected)
      .then((res) => {
        if (cancelled) return;
        const elapsed = Date.now() - started;
        setEvalData({ ...res, _sig: sig });
        setLoadingModel(null);
        if (elapsed > 600) {
          toast(`${res.model.short} holdout evaluated · ${fixed(res.metricsAt05.roc_auc, 4)} ROC-AUC`, 'teal');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setLoadingModel(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, selected, nonce]);

  const headers = (
    <StageHeader
      num="06"
      kicker="Error analysis"
      title="Accuracy hides the mistakes. Read them one by one."
      lede="A score tells you how often the model was right. An engineer wants to know who it gets wrong, how confidently, and what those customers have in common. The holdout rows below were never used for fitting or model selection — they are the closest thing to tomorrow’s customers."
    />
  );

  if (error) {
    return (
      <div className="stage">
        {headers}
        <ErrorNote error={error} onRetry={() => setNonce((n) => n + 1)} title="Evaluation failed" />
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
            label={`Evaluating ${modelMeta.name} on the untouched holdout…`}
            sub="Scoring every holdout row, building the threshold sweep, calibration deciles, permutation importance and listing the most confident mistakes. First view in a fresh server process takes a few seconds."
          />
          <div className="eval-loading-models">
            <span className="muted">Inspect another model:</span>
            {models.map((m) => (
              <button
                key={m.id}
                type="button"
                className={cx('pill', m.id === selected && 'active')}
                disabled={!!loadingModel}
                onClick={() => {
                  setInspectModel(sig, m.id);
                  setEvalData(null);
                }}
              >
                {m.short}
              </button>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  const m = evalData.metricsAt05;
  const errs = evalData.errors;
  const groups = errs.groupSummary;
  const holdout = evalData.holdout;
  const sat = evalData.isSaturated;
  // "Saturated" means confident AND right. A drifted model can also be confident
  // (almost all probabilities near 0 or 1) while being wrong half the time — that
  // is drift to study, not a clean cohort with nothing to learn from.
  const saturated = sat && sat.shareUncertain < sat.threshold && m.roc_auc >= 0.995;
  const rows = tab === 'fn' ? errs.falseNegatives : errs.falsePositives;
  const totalChurners = m.tp + m.fn;
  const totalStayers = m.fp + m.tn;

  const fnGroup = groups.fn;
  const tnGroup = groups.tn;
  const fpGroup = groups.fp;
  const tpGroup = groups.tp;

  const importance = evalData.featureImportance || [];
  const maxImp = Math.max(...importance.map((f) => f.importance), 0.0001);
  const topImp = importance[0];
  const negativeImp = importance.filter((f) => f.importance <= 0);

  const insightSnippets = [];
  if (fnGroup?.count && tnGroup?.count) {
    const dCalls = (fnGroup['Support Calls'] ?? 0) - (tnGroup['Support Calls'] ?? 0);
    const dDelay = (fnGroup['Payment Delay'] ?? 0) - (tnGroup['Payment Delay'] ?? 0);
    if (Math.abs(dCalls) > 0.05) {
      insightSnippets.push(
        `Missed churners averaged ${fixed(fnGroup['Support Calls'], 1)} support calls versus ${fixed(
          tnGroup['Support Calls'],
          1,
        )} for customers correctly left alone (${signed(dCalls, 1)}).`,
      );
    }
    if (Math.abs(dDelay) > 0.05) {
      insightSnippets.push(
        `They were also ${fixed(Math.abs(dDelay), 1)} days ${dDelay > 0 ? 'later' : 'earlier'} on payment on average.`,
      );
    }
  }
  if (fpGroup?.count && tnGroup?.count) {
    insightSnippets.push(
      `False alarms averaged ${fixed(fpGroup.Tenure, 1)} months of tenure versus ${fixed(
        tnGroup.Tenure,
        1,
      )} for true stayers — the model over-flags customers whose profile merely resembles churners.`,
    );
  }

  const question = `On the holdout, this model at a 0.50 threshold misses ${int(errs.fnCount)} real churners while raising ${int(
    errs.fpCount,
  )} false alarms. A missed churner costs roughly 10× a wasted retention offer. What is the most defensible next move?`;
  const explanation = `Missing a churner forfeits their future value (~$500); a wasted offer costs a discount (~$50). With a 10× asymmetry, lowering the threshold is usually right — you accept more false alarms to catch more real churners. Stage 07 turns that intuition into an explicit cost curve so you can choose the threshold with the numbers in front of you.`;

  return (
    <div className="stage">
      {headers}

      <Card className="pad inspect-strip">
        <div className="inspect-strip-main">
          <div>
            <div className="card-kicker">
              <Microscope size={14} /> Inspect model
            </div>
            <div className="inspect-strip-sub">
              Held-out data: <b>{holdout.label}</b> · {int(holdout.rows)} rows · churn rate{' '}
              {pct(holdout.churnRate)}
            </div>
          </div>
          <div className="pills">
            {models.map((mo) => (
              <HoverPreview
                key={mo.id}
                preview={
                  <div className="cp-card">
                    <div className="cp-title">{mo.name}</div>
                    <div className="cp-row">
                      <span>Role</span>
                      <b>{mo.role}</b>
                    </div>
                    <div className="cp-row">
                      <span>Family</span>
                      <b>{mo.family}</b>
                    </div>
                    <p className="cp-text">{mo.geometry}</p>
                  </div>
                }
              >
                <button
                  type="button"
                  className={cx('pill', selected === mo.id && 'active', mo.id === winnerId && 'has-crown')}
                  onClick={() => {
                    if (selected === mo.id) return;
                    setInspectModel(sig, mo.id);
                    setTab('fn');
                  }}
                >
                  {mo.short}
                  {mo.id === winnerId ? <span className="pill-crown">★</span> : null}
                </button>
              </HoverPreview>
            ))}
          </div>
        </div>
        {!hasArenaWinner ? (
          <div className="inspect-strip-note">
            <Info size={14} /> You have not run the Arena for this setup yet — the default inspector is{' '}
            {modelMeta.name}. <button type="button" className="link-btn" onClick={() => navigateTo('arena')}>Run the Arena →</button>
          </div>
        ) : null}
        {saturated ? (
          <div className="inspect-strip-sat">
            <TriangleAlert size={15} />
            <div>
              <b>{modelMeta.name} is saturated on this cohort.</b> Only {pct(sat.shareUncertain, 2)} of holdout rows
              get a probability between 0.05 and 0.95 — almost every prediction is a confident 0 or 1, so there are
              barely any errors to study at 0.50. This is worth knowing: the cohort’s tree structure is so clean that
              the model memorises its rulebook almost perfectly.{' '}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setInspectModel(sig, 'logreg');
                  setTab('fn');
                }}
              >
                Switch to Logistic Regression to study real mistakes →
              </button>
            </div>
          </div>
        ) : null}
      </Card>

      <div className="grid cols-4 gap-md">
        <Stat
          label="Holdout ROC-AUC"
          value={fixed(m.roc_auc, 4)}
          sub={`Brier ${fixed(m.brier, 4)} · log-loss ${fixed(m.log_loss, 4)}`}
          tone="teal"
          icon={Target}
        />
        <Stat
          label={`Recall @ 0.50`}
          value={pct(m.recall)}
          sub={`${int(m.tp)} of ${int(totalChurners)} churners caught`}
          tone="blue"
          icon={CheckpointIcon}
        />
        <Stat
          label={`Precision @ 0.50`}
          value={pct(m.precision)}
          sub={`${int(m.fp)} false alarms among ${int(m.tp + m.fp)} flagged`}
          tone="violet"
          icon={BellRing}
        />
        <Stat
          label="Mistakes at 0.50"
          value={
            <span className="stat-split">
              <span className="txt-amber">{int(errs.fnCount)}</span> FN
              <span className="sep">·</span>
              <span className="txt-blue">{int(errs.fpCount)}</span> FP
            </span>
          }
          sub={`${pct(errs.errorCount / holdout.rows, 2)} of holdout rows · accuracy ${pct(m.accuracy)}`}
          tone="amber"
          icon={TriangleAlert}
          count={errs.errorCount}
          countFormat={(v) => int(Math.round(v))}
        />
      </div>

      <Callout tone={saturated ? 'amber' : 'blue'} title={saturated ? 'Why there is so little to learn from here' : `What ${modelMeta.short} gets wrong`}>
        {saturated ? (
          <>
            The model is not merely good — it is near-perfect on this cohort, so its errors are rare edge cases, not
            patterns. That is a property of the data (the testing cohort follows clean, learnable rules) more than of
            any one algorithm. To practise reading mistakes, inspect the <b>Logistic Regression</b> baseline: it is
            forced to draw a straight line through cliff-shaped rules, so its errors are systematic and instructive.
          </>
        ) : (
          <>
            {insightSnippets.length ? (
              <>
                {insightSnippets[0]} {insightSnippets.slice(1).join(' ')}
              </>
            ) : (
              <>The error groups are small enough that their averages are noisy — read individual rows instead.</>
            )}{' '}
            {errs.fnCount > errs.fpCount
              ? `Most mistakes are false negatives: the model is too conservative at 0.50 and lets churners slip through.`
              : `Most mistakes are false positives: at 0.50 the model is trigger-happy and wastes offers on loyal customers.`}
          </>
        )}
      </Callout>

      <SectionTitle
        sub="The most confident mistakes come first — the rows where the model’s probability was furthest from what actually happened. Hover any row for a quick card."
      >
        Who is the model getting wrong?
      </SectionTitle>
      <Card className="pad">
        <div className="error-toolbar">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'fn', label: `Missed churners · ${int(errs.fnCount)}` },
              { value: 'fp', label: `False alarms · ${int(errs.fpCount)}` },
            ]}
          />
          <span className="error-toolbar-note">
            <Siren size={13} />
            {tab === 'fn'
              ? 'Sorted by lowest predicted probability — the misses the model was most sure about.'
              : 'Sorted by highest predicted probability — the alarms the model was most sure about.'}
          </span>
        </div>

        {rows.length ? (
          <div className="table-wrap">
            <table className="data error-table">
              <thead>
                <tr>
                  <th>Holdout row</th>
                  <th className="num">Model risk</th>
                  <th className="num">Age</th>
                  <th>Gender</th>
                  <th className="num">Tenure</th>
                  <th className="num">Usage</th>
                  <th className="num">Calls</th>
                  <th className="num">Delay</th>
                  <th>Plan</th>
                  <th>Contract</th>
                  <th className="num">Spend</th>
                  <th className="num">Last int.</th>
                  <th>Actual</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <HoverPreview
                    key={`${tab}-${row.row}`}
                    as="tr"
                    preview={<ErrorRowPreview row={row} kind={tab} />}
                  >
                    <td className="mono">#{row.row}</td>
                    <td className="num">
                      <div className="risk-cell">
                        <div className="risk-track">
                          <div
                            className={cx('risk-fill', tab === 'fn' ? 'amber' : 'blue')}
                            style={{ width: `${Math.max(2, row.probability * 100)}%` }}
                          />
                          <span className="risk-threshold-mark" style={{ left: '50%' }} />
                        </div>
                        <span className="mono">{pct(row.probability, 1)}</span>
                      </div>
                    </td>
                    <td className="num mono">{fixed(row.Age, 0)}</td>
                    <td>{row.Gender}</td>
                    <td className="num mono">{fixed(row.Tenure, 0)}</td>
                    <td className="num mono">{fixed(row['Usage Frequency'], 0)}</td>
                    <td className="num mono">{fixed(row['Support Calls'], 0)}</td>
                    <td className="num mono">{fixed(row['Payment Delay'], 0)}</td>
                    <td>{row['Subscription Type']}</td>
                    <td>{row['Contract Length']}</td>
                    <td className="num mono">{fixed(row['Total Spend'], 0)}</td>
                    <td className="num mono">{fixed(row['Last Interaction'], 0)}</td>
                    <td>
                      <Badge tone={row.actual === 1 ? 'amber' : 'slate'}>
                        {row.actual === 1 ? 'Churned' : 'Stayed'}
                      </Badge>
                    </td>
                  </HoverPreview>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-inline">
            <Copy size={16} /> There are no {tab === 'fn' ? 'false negatives' : 'false positives'} at the 0.50
            threshold for this model on this holdout — the model gets every case in this category right.
          </div>
        )}
        <p className="table-note">
          {tab === 'fn' ? (
            <>
              Every row is a customer who churned while the model scored them below the 0.50{' '}
              <Term id="threshold">decision threshold</Term>. Showing the top {rows.length} of {int(errs.fnCount)}{' '}
              misses. Ask what they share before blaming the algorithm — the pattern often becomes a feature, a
              threshold change, or a data problem.
            </>
          ) : (
            <>
              Every row is a loyal customer the model put above 0.50 and would have sent a retention offer to. Showing
              the top {rows.length} of {int(errs.fpCount)} false alarms. If these share a trait, the model has learned a
              proxy that is too broad.
            </>
          )}
        </p>
      </Card>

      <SectionTitle
        sub="For each outcome group, the average value of every numeric feature. Compare a mistake group with the correctly-classified customers who look most like it."
      >
        What do the error groups have in common?
      </SectionTitle>
      <Card className="table-card">
        <div className="table-wrap">
          <table className="data group-table">
            <thead>
              <tr>
                <th>Outcome group</th>
                <th className="num">Customers</th>
                <th className="num">Share of holdout</th>
                {NUMERIC_COLS.map((c) => (
                  <th className="num" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUP_ORDER.map((g) => {
                const gm = GROUP_META[g];
                const summary = groups[g];
                if (!summary) return null;
                const isMistake = g === 'fn' || g === 'fp';
                const isActive = (tab === 'fn' && g === 'fn') || (tab === 'fp' && g === 'fp');
                return (
                  <tr key={g} className={cx(isMistake && 'mistake-row', isActive && 'active-group')}>
                    <td>
                      <div className="group-cell">
                        <Badge tone={gm.tone} dot>
                          {gm.label}
                        </Badge>
                        <span className="group-plain">{gm.plain}</span>
                      </div>
                    </td>
                    <td className="num mono strong">{int(summary.count)}</td>
                    <td className="num mono">{pct(summary.count / holdout.rows, 1)}</td>
                    {NUMERIC_COLS.map((c) => (
                      <td className="num mono" key={c}>
                        {summary[c] == null ? '—' : fixed(summary[c], 1)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="table-note">
          Read the <b>FN</b> row against <b>TN</b>: both groups were predicted to stay, so the differences are what the
          model failed to separate. Read <b>FP</b> against <b>TN</b>: those are the loyal customers who merely look
          risky. A strong gap between <b>TP</b> and <b>FN</b> on a feature (like Support Calls) tells you the model
          relies on it — and misses the churners who do not fit the stereotype. Remember these are group averages, not
          individual explanations.
        </p>
        <div className="group-insight">
          {insightSnippets.map((s, i) => (
            <div className="group-insight-row" key={i}>
              <Search size={14} />
              <span>{s}</span>
            </div>
          ))}
        </div>
      </Card>

      <SectionTitle
        sub="Permutation importance asks: if I shuffle this one column in the holdout, how far does ROC-AUC fall? Bigger drop = the model leans on it more. Model-agnostic, in original units."
      >
        What is the model leaning on?
      </SectionTitle>
      <Card className="pad">
        <div className="imp-layout">
          <div className="imp-bars">
            {importance.map((f, i) => {
              const width = Math.max(0, f.importance) / maxImp;
              const negative = f.importance <= 0;
              return (
                <HoverPreview
                  key={f.feature}
                  block
                  preview={
                    <div className="cp-card">
                      <div className="cp-title">{f.feature}</div>
                      <div className="cp-row">
                        <span>AUC drop when shuffled</span>
                        <b className="mono">{signed(f.importance, 5)}</b>
                      </div>
                      <div className="cp-row">
                        <span>Std across 3 shuffles</span>
                        <b className="mono">± {fixed(f.std, 5)}</b>
                      </div>
                      <div className="cp-row">
                        <span>Rank</span>
                        <b className="mono">
                          {i + 1} of {importance.length}
                        </b>
                      </div>
                      <div className="cp-foot">
                        {f.importance <= 0
                          ? 'Shuffling this column did not hurt the score — the model barely uses it (or another correlated column covers for it).'
                          : f.importance > maxImp * 0.45
                            ? 'One of the load-bearing features of this model.'
                            : 'Real but secondary signal.'}
                      </div>
                    </div>
                  }
                >
                  <div className={cx('imp-row', i === 0 && 'top', negative && 'neg')}>
                    <span className="imp-rank mono">{String(i + 1).padStart(2, '0')}</span>
                    <span className="imp-name">{f.feature}</span>
                    <div className="imp-track">
                      <div
                        className={cx('imp-fill', negative ? 'slate' : i === 0 ? 'teal' : 'blue')}
                        style={{ width: `${Math.max(negative ? 0 : 2, width * 100)}%` }}
                      />
                    </div>
                    <span className="imp-val mono">{signed(f.importance, 4)}</span>
                  </div>
                </HoverPreview>
              );
            })}
          </div>
          <div className="imp-side">
            <div className="imp-side-block">
              <div className="card-kicker">
                <Braces size={14} /> How to read it
              </div>
              <p className="body-text">
                Top signal: <b>{topImp?.feature}</b> — shuffling it drops holdout ROC-AUC by{' '}
                <span className="mono">{fixed(topImp?.importance, 4)}</span> (± {fixed(topImp?.std, 4)}).
              </p>
              {negativeImp.length ? (
                <p className="body-text">
                  {negativeImp.length} feature{negativeImp.length === 1 ? '' : 's'} ({negativeImp.map((f) => f.feature).join(', ')}) show a
                  drop near or below zero: the model barely relies on them, or their signal is duplicated by a
                  correlated column. That is not proof they are useless — only that this model, on this cohort, can
                  ignore them.
                </p>
              ) : null}
            </div>
            <div className="imp-side-block">
              <div className="card-kicker">
                <Info size={14} /> One limitation
              </div>
              <p className="body-text muted">
                Permutation importance is computed on the holdout, not on training. It reflects what the <i>deployed</i>{' '}
                model uses to score unseen customers. With correlated features, shuffling one column leaves the other
                intact, so the pair can share or hide credit. For per-customer reasons, use the explanation panel in
                Stage 08 instead.
              </p>
            </div>
            <Disclosure label="Why 3 shuffles and 3,000 rows?" hint="Cost vs stability">
              <p className="body-text">
                Permutation importance needs one full pass over the holdout per feature per repeat. The backend samples{' '}
                {int(3000)} holdout rows and shuffles each of the 11 columns 3 times (33 model scorings), reporting
                the mean drop and standard deviation. Cheap, stable enough to rank features, and fast enough for an
                interactive page. The standard deviation tells you whether a small positive value is distinguishable
                from noise.
              </p>
            </Disclosure>
          </div>
        </div>
      </Card>

      <div className="grid cols-3 gap-md">
        <HoverTile
          icon={Users}
          tone="amber"
          title="False negative"
          main={
            <>
              Churner predicted to stay — <b>revenue walks out</b>
            </>
          }
          reveal="The most expensive mistake in churn: no offer is sent because the model said the customer was safe. Usually fixed by lowering the threshold."
        />
        <HoverTile
          icon={BellRing}
          tone="blue"
          title="False positive"
          main={
            <>
              Loyal customer flagged — <b>an offer is wasted</b>
            </>
          }
          reveal="Cheap per case (a discount cost), but at large volume it adds up. Usually fixed by raising the threshold or improving precision."
        />
        <HoverTile
          icon={Microscope}
          tone="teal"
          title="What next?"
          main={
            <>
              The same model at a <b>different threshold</b> is a different product
            </>
          }
          reveal="Errors are a function of the cut-off, not just the model. Stage 07 prices each mistake and lets you pick the cut-off deliberately."
        />
      </div>

      <Checkpoint
        id="errors"
        question={question}
        options={[
          'Raise the threshold — fewer false alarms is always cleaner.',
          'Lower the threshold so the model flags more customers: catching missed churners is worth more false alarms than it costs.',
          'Leave it at 0.50 — the default threshold is the unbiased choice.',
          'Switch to a model with higher accuracy and ignore the errors.',
        ]}
        correct={1}
        explanation={explanation}
        wrongHint="Compare the cost of one false negative ($500 lost customer) with one false positive ($50 wasted offer). Which side of the confusion matrix should you shrink first?"
      />

      <div className="cta-row">
        <button type="button" className="btn primary" onClick={() => navigateTo('threshold')}>
          Take these mistakes to the cost curve <ArrowRight size={15} />
        </button>
      </div>

      <PageNav current="errors" />
    </div>
  );
}

function CheckpointIcon(props) {
  return <Target {...props} />;
}
