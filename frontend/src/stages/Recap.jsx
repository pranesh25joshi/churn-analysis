import { useState } from 'react';
import {
  BookOpen,
  Database,
  Layers,
  Trophy,
  SlidersHorizontal,
  ShieldCheck,
  ArrowRight,
  RotateCcw,
  CircleCheck,
  CircleDashed,
  Radar,
  FlaskConical,
  Gauge,
  Scale,
  Rocket,
  TriangleAlert,
  Sparkles,
  Braces,
  RefreshCw,
  Eye,
  Users,
} from 'lucide-react';
import { useLab, navigateTo } from '../state.jsx';
import { STAGES } from '../nav.js';
import {
  StageHeader,
  Card,
  Callout,
  PageNav,
  Badge,
  SectionTitle,
  Reveal,
  MiniBar,
} from '../components/ui.jsx';
import { HoverTile, HoverPreview, toast } from '../components/interactive.jsx';
import { pct, fixed, kbSize, ms, cx, signed } from '../lib/format.js';

const LOOP = [
  {
    id: 'diagnose',
    icon: Eye,
    title: '1 · Diagnose before you model',
    stages: ['inspect', 'trust'],
    principle:
      'Shape, missingness, target balance, duplicates, drift. If the data contradicts itself or the label rules change between cohorts, no algorithm choice saves you.',
    lab: 'You found one blank row, dropped an ID, discovered the two CSVs follow different rulebooks (adversarial AUC 0.75), and chose which data to train on.',
  },
  {
    id: 'boundary',
    icon: FlaskConical,
    title: '2 · Read the boundary shape',
    stages: ['boundary'],
    principle:
      'Flat-then-cliff relationships favour splits (trees). Smooth monotone trends favour linear models. Check the constraints — latency, scale, probability quality — before fitting.',
    lab: 'You saw churn jump at 5 support calls and after late payments, and used that plus the API constraints to eliminate Naive Bayes, KNN and SVM before fitting any of them.',
  },
  {
    id: 'features',
    icon: Layers,
    title: '3 · Engineer inside a pipeline',
    stages: ['features'],
    principle:
      'A feature is a hypothesis. Test it with cross-validation against a baseline, keep it only if the lift beats fold-to-fold noise, and put every scaler, encoder and binner inside one Pipeline so nothing leaks.',
    lab: 'You found ratios add a hair of AUC to Logistic Regression, while quantile bins add multiple points — the bottleneck was boundary shape, not missing columns. Trees gain nothing from bins.',
  },
  {
    id: 'arena',
    icon: Trophy,
    title: '4 · Compare candidates honestly',
    stages: ['arena'],
    principle:
      'Same folds, same features, swap only the classifier. Judge validation AUC, train-minus-validation gap, fit time, single-row latency and artifact size together.',
    lab: 'You ran the baseline and the candidates, saw Naive Bayes trail the field, and learned why a near-tie on AUC is settled by serving cost and the untouched holdout.',
  },
  {
    id: 'decide',
    icon: SlidersHorizontal,
    title: '5 · Read mistakes, then price the threshold',
    stages: ['errors', 'threshold'],
    principle:
      'Inspect the false negatives and false positives, not just the score. Then choose the cut-off from the cost of each mistake — not from the 0.50 default.',
    lab: 'You compared error groups, read permutation importance, and swept the threshold against an explicit cost for a missed churner vs a wasted offer.',
  },
  {
    id: 'ship',
    icon: Rocket,
    title: '6 · Explain, then ship with monitoring',
    stages: ['predict', 'recap'],
    principle:
      'A score must come with reasons and an action. Explanations are what-if model sensitivities, not causal proof. Monitor drift, calibration and decision outcomes in production.',
    lab: 'You scored a raw customer live, saw contributions versus a typical customer, and tied the flag decision to your threshold and costs.',
  },
];

export default function Recap() {
  const { meta, settings, state, sig, currentRuns, winnerInfo, resetLab, setThreshold, setCosts } = useLab();
  const [confirmReset, setConfirmReset] = useState(false);
  const [checked, setChecked] = useState({});

  const strategy = meta.strategies.find((s) => s.id === settings.strategy);
  const winner = winnerInfo?.winner;
  const runs = Object.values(currentRuns);
  const solved = STAGES.filter((s) => state.checkpoints[s.id]?.correct);
  const solvedCount = solved.length;
  const totalStages = STAGES.length;
  const threshold = state.thresholds[sig] ?? 0.5;
  const nextStage = STAGES.find((s) => !state.checkpoints[s.id]?.correct);

  const featureLabel = settings.features.length
    ? settings.features.map((f) => f.replace(/_/g, ' ')).join(', ')
    : 'raw columns only';
  const ratioLabel = `${settings.features.length} ratio${settings.features.length === 1 ? '' : 's'}${
    settings.binNumeric ? ' + threshold bins' : ''
  }`;

  const decisions = [
    {
      id: 'trust',
      icon: Database,
      label: 'Dataset strategy',
      value: strategy?.label,
      detail: strategy?.summary,
    },
    {
      id: 'features',
      icon: Layers,
      label: 'Feature set',
      value: ratioLabel,
      detail: `${featureLabel}${settings.binNumeric ? ' · quantile bins on 6 numeric columns' : ''}`,
    },
    {
      id: 'arena',
      icon: Trophy,
      label: 'Arena leader',
      value: winner ? winner.model.name : runs.length ? 'No winner yet' : 'Not run yet',
      detail: winner ? (
        <>
          Validation ROC-AUC <b className="mono">{fixed(winner.metrics.roc_auc.mean, 4)}</b> · F1{' '}
          {fixed(winner.metrics.f1.mean, 3)} · gap {signed(winner.overfitGap, 4)} · {kbSize(winner.artifactKB)} ·{' '}
          {ms(winner.latencyMs)} per row. {runs.length} of {meta.arenaModels.length} models fitted for this setup.
        </>
      ) : (
        'Run the Model Arena for your current setup so the lab can pick a leader by validation ROC-AUC, then latency and size.'
      ),
    },
    {
      id: 'threshold',
      icon: SlidersHorizontal,
      label: 'Threshold & costs',
      value: `t = ${threshold.toFixed(2)} · $${state.costs.fn} / $${state.costs.fp}`,
      detail: `A missed churner costs $${state.costs.fn}; a wasted offer costs $${state.costs.fp}. Break-even risk = ${
        state.costs.fn + state.costs.fp > 0 ? pct(state.costs.fp / (state.costs.fn + state.costs.fp), 1) : '—'
      } (flag above it if probabilities are calibrated).`,
    },
  ];

  const production = [
    {
      icon: Radar,
      title: 'Monitor drift, not just accuracy',
      text: 'Log input distributions and score distributions weekly. Run adversarial validation on recent-vs-training data, and alert on PSI or KS shift per feature. A model does not fail loudly; the world moves under it.',
    },
    {
      icon: Gauge,
      title: 'Track calibration over time',
      text: 'ROC-AUC can stay high while probabilities drift. Keep a reliability plot on recent labelled outcomes; if the top decile predicts 80% and observes 55%, recalibrate before trusting any cost-based threshold.',
    },
    {
      icon: RefreshCw,
      title: 'Retrain on a schedule or on alarm',
      text: 'Define the retraining trigger before launch (e.g. monthly, or when holdout AUC drops 2 points). Keep the pipeline as one versioned artifact so retraining reproduces preprocessing exactly.',
    },
    {
      icon: Scale,
      title: 'Re-tune the threshold with the business',
      text: 'Thresholds are product decisions. Revisit them when offer costs, prices or retention capacity change. The optimal cut-off is a moving target, not a constant.',
    },
    {
      icon: Users,
      title: 'Check fairness across segments',
      text: 'Compare recall and false-positive rates by age band, gender and plan. A model can be accurate overall and systematically miss older or basic-tier customers. If it does, say so and decide what to do.',
    },
    {
      icon: FlaskConical,
      title: 'Test interventions with experiments',
      text: 'A risk score is a hypothesis about who will churn, not proof that an offer saves them. Hold out a control group from retention campaigns to measure lift, not just correlation.',
    },
  ];

  const experiments = [
    {
      title: 'Run the honest benchmark',
      text: 'Switch the dataset strategy to Original split, run HistGB in the Arena, and compare Train AUC with Validation AUC. Watch the gap become a chasm — that is drift, not over-fitting.',
      stage: 'trust',
      action: 'Open Trust Check',
    },
    {
      title: 'Give the linear model bins',
      text: 'On Features & Pipeline, keep LogReg as the probe and toggle threshold bins on. Watch validation AUC jump by roughly 0.04 without a single new data row.',
      stage: 'features',
      action: 'Open Feature Lab',
    },
    {
      title: 'Make mistakes expensive',
      text: 'On Threshold & Cost, set a missed churner to $5,000 and a wasted offer to $25. Watch the optimal threshold collapse toward zero — and think about whether the retention team could handle the offer volume.',
      stage: 'threshold',
      action: 'Open Threshold & Cost',
    },
    {
      title: 'Score a loyal customer who looks risky',
      text: 'On Explain & Predict, load the loyal regular profile, then raise Payment Delay and Support Calls one at a time. Watch which feature flips the decision and by how much.',
      stage: 'predict',
      action: 'Open Predict',
    },
  ];

  const reset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      toast('Press “Erase everything” again to confirm', 'amber');
      return;
    }
    resetLab();
  };

  return (
    <div className="stage">
      <StageHeader
        num="09"
        kicker="Your playbook"
        title="You just worked the loop an ML engineer works."
        lede="The algorithms were never the point. The point was the sequence of judgement calls — trust the data, read the shape, test hypotheses, compare trade-offs, price the mistakes, explain the score. Here is what you decided in this lab, and how to keep using it after you close the tab."
      />

      <div className="recap-progress-card">
        <div className="recap-progress-top">
          <div>
            <div className="card-kicker">
              <BookOpen size={14} /> Lab progress
            </div>
            <div className="recap-progress-title">
              {solvedCount} of {totalStages} checkpoints solved
            </div>
          </div>
          <div className="recap-progress-badge">
            <span className="recap-progress-num mono">{Math.round((solvedCount / totalStages) * 100)}%</span>
            <Badge tone={solvedCount === totalStages ? 'teal' : 'slate'} dot>
              {solvedCount === totalStages ? 'Lab complete' : nextStage ? `Next up: ${nextStage.num} ${nextStage.nav}` : 'Keep going'}
            </Badge>
          </div>
        </div>
        <MiniBar value={solvedCount / totalStages} tone={solvedCount === totalStages ? 'teal' : 'amber'} />
        <div className="recap-dots">
          {STAGES.map((s) => {
            const ok = !!state.checkpoints[s.id]?.correct;
            return (
              <button
                key={s.id}
                type="button"
                className={cx('recap-dot', ok && 'done')}
                title={`${s.num} ${s.nav}${ok ? ' · solved' : ' · not yet solved'}`}
                onClick={() => navigateTo(s.id)}
              >
                {ok ? <CircleCheck size={15} /> : <CircleDashed size={15} />}
                <span>{s.nav}</span>
              </button>
            );
          })}
        </div>
        {nextStage ? (
          <div className="recap-next">
            <span>
              <b>One stage is still open:</b> {nextStage.num} · {nextStage.nav}. It only takes the checkpoint at the
              bottom of the page.
            </span>
            <button type="button" className="btn primary small" onClick={() => navigateTo(nextStage.id)}>
              Go to {nextStage.nav} <ArrowRight size={14} />
            </button>
          </div>
        ) : (
          <div className="recap-next done">
            <span>
              <CircleCheck size={16} /> All ten checkpoints solved. You have walked the full loop — try the reset button
              below when you want to explain it to someone else from scratch.
            </span>
          </div>
        )}
      </div>

      <SectionTitle sub="These are pulled live from the choices stored in this browser. Every decision links back to the stage where you made it.">
        The decisions you made
      </SectionTitle>
      <div className="decisions-grid">
        {decisions.map((d) => {
          const Icon = d.icon;
          return (
            <Card spotlight key={d.id} className="pad decision-card">
              <div className="decision-top">
                <span className="decision-icon">
                  <Icon size={16} />
                </span>
                <span className="decision-label">{d.label}</span>
                <button type="button" className="link-btn" onClick={() => navigateTo(d.id)}>
                  revisit →
                </button>
              </div>
              <div className="decision-value">{d.value}</div>
              <div className="decision-detail">{d.detail}</div>
            </Card>
          );
        })}
      </div>

      <div className="grid cols-2 gap-md">
        <Card className="pad">
          <div className="card-kicker">
            <Braces size={14} /> The dataset decision, restated
          </div>
          <h3 className="card-title">Why {strategy?.label.toLowerCase()} is a defensible choice — and its cost</h3>
          <p className="body-text">{strategy?.summary}</p>
          <p className="body-text">
            <b>In its favour:</b> {strategy?.pro}
          </p>
          <p className="body-text">
            <b>What you give up:</b> {strategy?.con}
          </p>
          {settings.strategy !== 'clean_cohort' ? (
            <Callout tone="amber" title="You are currently exploring a non-recommended strategy">
              That is a fine place to learn from. Just remember: a model trained on the original or merged split is not
              the one you would ship if the testing cohort reflects today’s customers. Switch back to <b>Clean cohort</b>{' '}
              on the Trust Check stage for the production-style walkthrough.
            </Callout>
          ) : (
            <Callout tone="teal" title="This is the strategy you would ship from">
              One consistent rulebook, a stratified 80/20 split and 5-fold cross-validation on the training pool only.
              The holdout stays untouched until error analysis, threshold tuning and prediction — which is exactly when
              an engineer is allowed to look at it.
            </Callout>
          )}
        </Card>

        <Card className="pad">
          <div className="card-kicker">
            <ShieldCheck size={14} /> The five questions to ask on any ML task
          </div>
          <h3 className="card-title">A reusable checklist</h3>
          <ol className="how-list recap-checklist">
            <li>
              <b>What is the decision, and what does each mistake cost?</b> If you cannot answer this, you are not ready
              to choose a metric.
            </li>
            <li>
              <b>Can I trust the validation split?</b> Is it i.i.d. with the future? Leakage, drift and duplicate rows
              are the three silent killers.
            </li>
            <li>
              <b>What shape is the boundary?</b> Slopes, cliffs, interactions and pure-noise features should dictate
              model families before any leaderboard exists.
            </li>
            <li>
              <b>What does the simplest baseline score?</b> A complex model that does not clearly beat it is just a
              bigger artifact.
            </li>
            <li>
              <b>What does the model get wrong, and who does it hurt?</b> Read the errors, check calibration and
              fairness, then set the threshold from cost.
            </li>
          </ol>
          <Reveal prompt="If a colleague joins your team tomorrow and asks “which model should I use for churn?”, what would you tell them to do first?">
            <p>
              Ask for the data and the decision. Inspect the rows, compare distributions across time or cohorts, and
              check whether the label rules are stable. Then start with a cheap baseline and a pipeline, read the
              boundary shape, and only add complexity when validation shows a real lift. The model name is the last
              question, not the first — and the threshold is chosen after the model with the business in the room.
            </p>
          </Reveal>
        </Card>
      </div>

      <SectionTitle sub="Six habits that generalise beyond churn and beyond this dataset. Each one maps to stages you can revisit.">
        The engineer’s loop
      </SectionTitle>
      <div className="loop-recap-grid">
        {LOOP.map((step) => {
          const Icon = step.icon;
          return (
            <HoverPreview
              key={step.id}
              block
              preview={
                <div className="cp-card">
                  <div className="cp-title">{step.title}</div>
                  <p className="cp-text">{step.principle}</p>
                  <div className="cp-foot">Jump to: {step.stages.map((id) => STAGES.find((s) => s.id === id)?.nav).join(' → ')}</div>
                </div>
              }
            >
              <Card spotlight className="pad loop-recap-card">
                <div className="loop-recap-top">
                  <span className="loop-recap-icon">
                    <Icon size={16} />
                  </span>
                  <span className="loop-recap-title">{step.title}</span>
                </div>
                <p className="loop-recap-principle">{step.principle}</p>
                <div className="loop-recap-lab">
                  <Sparkles size={13} /> {step.lab}
                </div>
                <div className="loop-recap-links">
                  {step.stages.map((id) => {
                    const st = STAGES.find((s) => s.id === id);
                    const ok = !!state.checkpoints[id]?.correct;
                    return (
                      <button key={id} type="button" className="link-btn" onClick={() => navigateTo(id)}>
                        {st.num} {st.nav} {ok ? '✓' : '→'}
                      </button>
                    );
                  })}
                </div>
              </Card>
            </HoverPreview>
          );
        })}
      </div>

      <SectionTitle sub="The lab ends where real work begins. Click each card once you have a plan for it in your own project.">
        What to put in place before production
      </SectionTitle>
      <div className="prod-grid">
        {production.map((p) => {
          const Icon = p.icon;
          const on = !!checked[p.title];
          return (
            <button
              key={p.title}
              type="button"
              className={cx('prod-card', on && 'checked')}
              onClick={() => setChecked((prev) => ({ ...prev, [p.title]: !prev[p.title] }))}
              aria-pressed={on}
            >
              <div className="prod-top">
                <span className="prod-icon">
                  {on ? <CircleCheck size={16} /> : <Icon size={16} />}
                </span>
                <span className="prod-title">{p.title}</span>
              </div>
              <p className="prod-text">{p.text}</p>
              <span className="prod-hint">{on ? 'In your plan ✓' : 'Click to add to your plan'}</span>
            </button>
          );
        })}
      </div>

      <SectionTitle sub="If you want to go deeper, these are the highest-leverage things to change on the pages you already know.">
        Try it yourself
      </SectionTitle>
      <div className="grid cols-2 gap-md">
        {experiments.map((e) => (
          <Card key={e.title} spotlight className="pad experiment-card">
            <div className="experiment-title">{e.title}</div>
            <p className="body-text">{e.text}</p>
            <button type="button" className="btn ghost small" onClick={() => navigateTo(e.stage)}>
              {e.action} <ArrowRight size={13} />
            </button>
          </Card>
        ))}
      </div>

      <Callout tone="violet" title="One sentence to keep">
        Good ML engineering is not “which model wins?” — it is “what does the data let me claim, what does each mistake
        cost, and can I show my reasoning to someone who has to act on it?”
      </Callout>

      <Card className="pad reset-card">
        <div>
          <div className="card-kicker">
            <TriangleAlert size={14} /> Reset the lab
          </div>
          <p className="body-text">
            Clearing the lab erases every run, checkpoint, threshold, cost and stored choice from this browser
            (localStorage). Nothing on the server or in the CSV files changes; cached model scores will simply be
            recomputed as you go.
          </p>
        </div>
        <div className="reset-actions">
          {confirmReset ? (
            <>
              <button type="button" className="btn danger" onClick={reset}>
                <TriangleAlert size={14} /> Erase everything
              </button>
              <button type="button" className="btn ghost" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="btn ghost" onClick={reset}>
              <RotateCcw size={14} /> Reset the lab…
            </button>
          )}
        </div>
      </Card>

      <PageNav current="recap" />
    </div>
  );
}
