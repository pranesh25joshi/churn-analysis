import {
  Compass,
  Search,
  Target,
  Spline,
  FlaskConical,
  Scale,
  SlidersHorizontal,
  ArrowRight,
  Database,
  TriangleAlert,
  CheckCircle2,
} from 'lucide-react';
import { StageHeader, Card, Callout, Checkpoint, PageNav, Reveal } from '../components/ui.jsx';
import { useLab, navigateTo } from '../state.jsx';
import { int, pct } from '../lib/format.js';

const LOOP = [
  {
    icon: Search,
    title: 'Diagnose',
    text: 'Inspect shape, types, missingness, target balance and drift. What is the data really like?',
    stage: '01 – 02',
  },
  {
    icon: Target,
    title: 'Set the floor',
    text: 'Fit a fast, simple baseline. It gives every later model a number to beat and exposes under-fitting.',
    stage: '05',
  },
  {
    icon: Spline,
    title: 'Match the geometry',
    text: 'Ask whether churn moves in slopes or cliffs. Let that eliminate model families before you fit them.',
    stage: '03',
  },
  {
    icon: FlaskConical,
    title: 'Engineer honestly',
    text: 'Add domain ratios inside a Pipeline and keep a feature only if cross-validation improves.',
    stage: '04',
  },
  {
    icon: Scale,
    title: 'Compare trade-offs',
    text: 'Validation AUC, over-fit gap, fit time, single-row latency, artifact size — not one lucky score.',
    stage: '05',
  },
  {
    icon: SlidersHorizontal,
    title: 'Tune the decision',
    text: 'A probability is not a decision. Pick a threshold from the cost of false negatives vs false positives.',
    stage: '07',
  },
];

export default function Brief() {
  const { overview } = useLab();
  const train = overview?.files?.train;
  const test = overview?.files?.test;
  const lo = Math.round(Math.min(train?.churn?.rate ?? 0, test?.churn?.rate ?? 0) * 100);
  const hi = Math.round(Math.max(train?.churn?.rate ?? 0, test?.churn?.rate ?? 0) * 100);
  return (
    <div className="stage">
      <StageHeader
        num="00"
        kicker="The brief"
        title={
          <>
            Before you fit a model, learn to think like the person who has to <span className="accent">ship it</span>.
          </>
        }
        lede={
          <>
            You are the ML engineer at a subscription business. Customers are leaving and you have two CSV files.
            Your job is not to run the most algorithms — it is to make a sequence of <b>defensible decisions</b>. This
            lab walks through those decisions in order, using your data, with experiments you can rerun yourself.
          </>
        }
      />

      <Callout tone="teal" title="The mindset: diagnose first, model second">
        Most beginners treat machine learning like a slot machine: dump eight classifiers into a loop, sort by
        accuracy, ship whoever lands on top. An engineer works the other way around — the shape of the data
        eliminates the wrong models <i>before</i> <code>.fit()</code> is ever called, and complexity is added only
        when you can show a simpler model fails for a specific reason.
      </Callout>

      <section className="loop-grid">
        {LOOP.map((step, i) => {
          const Icon = step.icon;
          return (
            <div className="loop-step" key={step.title}>
              <div className="loop-top">
                <span className="loop-num">{String(i + 1).padStart(2, '0')}</span>
                <span className="loop-icon">
                  <Icon size={17} />
                </span>
              </div>
              <div className="loop-title">{step.title}</div>
              <p className="loop-text">{step.text}</p>
              <div className="loop-stage">Stage {step.stage}</div>
            </div>
          );
        })}
      </section>

      <div className="grid cols-2 gap-lg">
        <Card className="pad">
          <div className="card-kicker">
            <Database size={14} /> The raw material
          </div>
          <h3 className="card-title">Two files that look like a train / test split</h3>
          <div className="file-mini-grid">
            <div className="file-mini">
              <div className="file-mini-name mono">customer_churn_dataset-training-master.csv</div>
              <div className="file-mini-rows">{train ? int(train.rows) : '…'}</div>
              <div className="file-mini-meta">rows · {train?.cols ?? 12} columns</div>
            </div>
            <div className="file-mini">
              <div className="file-mini-name mono">customer_churn_dataset-testing-master.csv</div>
              <div className="file-mini-rows">{test ? int(test.rows) : '…'}</div>
              <div className="file-mini-meta">rows · {test?.cols ?? 12} columns</div>
            </div>
          </div>
          <p className="body-text">
            The target is <code>Churn</code>: <b>1</b> = the customer left, <b>0</b> = they stayed. Ten columns
            describe the customer — age, tenure, usage, support calls, payment delay, subscription, contract, spend,
            last interaction, gender — plus a <code>CustomerID</code>.
          </p>
          <Callout tone="amber" title="Spoiler you will prove in Stage 02">
            The two files do <b>not</b> follow the same rulebook. A model that looks perfect on one can collapse on
            the other. Deciding what to do about that is your first real engineering decision.
          </Callout>
        </Card>

        <Card className="pad">
          <div className="card-kicker">
            <TriangleAlert size={14} /> Why accuracy alone is a trap
          </div>
          <h3 className="card-title">The score is not the goal — the decision is</h3>
          <p className="body-text">
            The target is roughly balanced: about <b>{train ? pct(train.churn.rate, 0) : '…'}</b> churn in the
            training file and <b>{test ? pct(test.churn.rate, 0) : '…'}</b> in the testing file. That means a useless
            model which predicts “everyone churns” already scores {train && test ? `${lo}–${hi}%` : '…'} accuracy.
          </p>
          <p className="body-text">
            Worse, accuracy treats both mistakes as equally bad. In churn they rarely are:
          </p>
          <div className="cost-compare">
            <div className="cost-item bad">
              <div className="cost-tag">False negative</div>
              <div className="cost-title">You miss a churner</div>
              <div className="cost-text">No retention offer is sent. You lose the customer and their future value.</div>
            </div>
            <div className="cost-item warn">
              <div className="cost-tag">False positive</div>
              <div className="cost-title">You flag a loyal customer</div>
              <div className="cost-text">You spend a discount on someone who would have stayed. Annoying, but cheaper.</div>
            </div>
          </div>
          <p className="body-text">
            So you will track <b>ROC-AUC</b> (can the model rank risk?), <b>recall</b> (how many churners did we
            catch?), <b>precision</b> (how many alarms were real?) and <b>F1</b> — and later turn probabilities into
            decisions with an explicit cost per mistake.
          </p>
        </Card>
      </div>

      <Card className="pad">
        <div className="card-kicker">
          <Compass size={14} /> How to use this lab
        </div>
        <div className="grid cols-3 gap-md">
          <div className="how-item">
            <CheckCircle2 size={16} className="how-icon" />
            <div>
              <b>Numbers are live.</b> Every table, curve and score on every page is computed from the two CSVs when
              you open it — nothing is a screenshot.
            </div>
          </div>
          <div className="how-item">
            <CheckCircle2 size={16} className="how-icon" />
            <div>
              <b>Your choices flow through.</b> Dataset strategy, engineered features and the Arena winner follow
              you across stages, shown in the chips at the top right.
            </div>
          </div>
          <div className="how-item">
            <CheckCircle2 size={16} className="how-icon" />
            <div>
              <b>Checkpoints check you.</b> Each stage ends with one question. Solve them to fill the progress bar —
              and use “Reveal the finding” cards to test your own reasoning first.
            </div>
          </div>
        </div>
        <Reveal prompt="What do you think the first thing an engineer does when handed these two files? (Not fit a model.)" label="Reveal the first move">
          <p>
            <b>Understand the data before touching an estimator.</b> Check what each row is, what is missing, what the
            target looks like, and whether the two files even come from the same population. Then set up a validation
            harness you trust. The rest of the lab starts there.
          </p>
        </Reveal>
        <div className="cta-row">
          <button type="button" className="btn primary" onClick={() => navigateTo('inspect')}>
            Start: inspect the data <ArrowRight size={15} />
          </button>
          <button type="button" className="btn ghost" onClick={() => navigateTo('arena')}>
            I've seen the theory — take me to the Model Arena
          </button>
        </div>
      </Card>

      <Checkpoint
        id="brief"
        question="A teammate says: “Just run every classifier, sort by accuracy and ship the top one.” What is the biggest flaw in that plan?"
        options={[
          'It is too slow — accuracy should be replaced by training speed.',
          'It skips diagnosis: accuracy hides what mistakes cost, and a single score hides over-fitting, drift, latency and model size.',
          'Nothing is wrong — the model with the highest accuracy is always the best choice.',
          'It uses too few algorithms; adding a neural network would fix it.',
        ]}
        correct={1}
        explanation="Diagnose first, model second. The data's shape eliminates most families before you fit anything. Then you compare a baseline against candidates on validation AUC, over-fit gap, latency and artifact size — and finally pick a threshold using what mistakes cost the business."
        wrongHint="Think about what accuracy does not tell you: which mistakes were made, whether the model generalises, and what it costs to serve."
      />

      <PageNav current="brief" />
    </div>
  );
}
