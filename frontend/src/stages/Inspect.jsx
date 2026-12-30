import { useEffect, useState } from 'react';
import { ArrowDown, Database, FileText, CircleSlash, Copy, Rows3 } from 'lucide-react';
import { api } from '../api.js';
import { useLab } from '../state.jsx';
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
  MiniBar,
} from '../components/ui.jsx';
import { pct, int, fixed, cx } from '../lib/format.js';

function rangeText(col, kind) {
  if (!col) return '—';
  if (kind === 'number') {
    if (col.name === 'CustomerID') return `1 – ${int(col.max)}`;
    if (col.name === 'Churn') return '0 or 1';
    const fmt = col.integer ? (v) => int(Math.round(v)) : (v) => fixed(v, 0);
    return `${fmt(col.min)} – ${fmt(col.max)}`;
  }
  if (col.name === 'Gender' || col.name === 'Subscription Type' || col.name === 'Contract Length') {
    return (col.top || []).map((t) => t.value).join(' · ');
  }
  return col.top?.length ? col.top.map((t) => t.value).join(' · ') : '—';
}

function roleLabel(role) {
  if (role === 'id') return 'ID';
  if (role === 'target') return 'Target';
  if (role === 'numeric') return 'Numeric';
  return 'Categorical';
}

function roleTone(role) {
  if (role === 'id') return 'slate';
  if (role === 'target') return 'rose';
  if (role === 'numeric') return 'blue';
  return 'violet';
}

export default function Inspect() {
  const { meta } = useLab();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = () => {
    setError(null);
    api.overview().then(setData).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  if (error) {
    return (
      <div className="stage">
        <StageHeader num="01" kicker="Inspect the data" title="Look at the data before you look at models." />
        <ErrorNote error={error} onRetry={load} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="stage">
        <StageHeader num="01" kicker="Inspect the data" title="Look at the data before you look at models." />
        <Loading label="Reading both CSV files…" sub="Counting rows, missing cells, duplicates and the target split." />
      </div>
    );
  }

  const train = data.files.train;
  const test = data.files.test;
  const trainCols = Object.fromEntries(train.columns.map((c) => [c.name, c]));
  const testCols = Object.fromEntries(test.columns.map((c) => [c.name, c]));
  const testRows = test.rows;
  const totalChurn = test.churn.churned + test.churn.stayed;
  const accLo = Math.round(Math.min(train.churn.rate, test.churn.rate) * 100);
  const accHi = Math.round(Math.max(train.churn.rate, test.churn.rate) * 100);

  return (
    <div className="stage">
      <StageHeader
        num="01"
        kicker="Inspect the data"
        title="Look at the data before you look at models."
        lede="Five minutes of inspection prevents hours of wrong modelling. Here is what is actually inside the two CSVs, computed live — the same checks any engineer runs first: shape, missingness, target balance, column roles and duplicates."
      />

      <div className="grid cols-4 gap-md">
        <Stat label="Training file" value={int(train.rows)} sub="rows × 12 columns" tone="amber" icon={Database} />
        <Stat label="Testing file" value={int(test.rows)} sub="rows × 12 columns" tone="teal" icon={FileText} />
        <Stat
          label="Missing cells (train)"
          value={int(train.missingTotal)}
          sub={`= ${train.blankRows} completely blank row × 12 columns`}
          tone="rose"
          icon={CircleSlash}
        />
        <Stat
          label="Duplicate rows (no ID)"
          value={`${train.duplicateRows} / ${test.duplicateRows}`}
          sub="train / test — nothing to de-duplicate"
          tone="slate"
          icon={Copy}
        />
      </div>

      <div className="grid cols-2 gap-md">
        {[
          { key: 'train', label: 'training-master.csv', file: train, tone: 'amber' },
          { key: 'test', label: 'testing-master.csv', file: test, tone: 'teal' },
        ].map(({ key, label, file, tone }) => (
          <Card className="pad" key={key}>
            <div className="file-card-head">
              <div>
                <div className="card-kicker">{key === 'train' ? 'Training file' : 'Testing file'}</div>
                <div className="file-name mono">{label}</div>
              </div>
              <Badge tone={tone}>{int(file.rows)} × {file.cols}</Badge>
            </div>
            <div className="split-block">
              <div className="split-top">
                <span>Target split</span>
                <span className="mono">
                  churn rate <b>{pct(file.churn.rate)}</b>
                </span>
              </div>
              <div className="split-bar" role="img" aria-label={`Churn ${pct(file.churn.rate)}`}>
                <div className="split-seg churn" style={{ width: `${file.churn.rate * 100}%` }} />
                <div className="split-seg stay" style={{ width: `${(1 - file.churn.rate) * 100}%` }} />
              </div>
              <div className="split-legend">
                <span>
                  <i className="legend-dot churn" /> Churned (1) · <b>{int(file.churn.churned)}</b> · {pct(file.churn.rate)}
                </span>
                <span>
                  <i className="legend-dot stay" /> Stayed (0) · <b>{int(file.churn.stayed)}</b> · {pct(1 - file.churn.rate)}
                </span>
              </div>
            </div>
            <div className="mini-facts">
              <div>
                <span>Missing cells</span>
                <b>{int(file.missingTotal)}</b>
              </div>
              <div>
                <span>Blank rows</span>
                <b>{int(file.blankRows)}</b>
              </div>
              <div>
                <span>Duplicates (no ID)</span>
                <b>{int(file.duplicateRows)}</b>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <SectionTitle
        sub="Twelve columns: one identifier, ten candidate features, one label. The ‘engineer's move’ column is the decision each column forces."
      >
        Columns, roles and what to do with each
      </SectionTitle>

      <Card className="table-card">
        <div className="table-wrap">
          <table className="data columns-table">
            <thead>
              <tr>
                <th>Column</th>
                <th>Type</th>
                <th>Values in testing file</th>
                <th>Missing tr / te</th>
                <th>Engineer's move</th>
              </tr>
            </thead>
            <tbody>
              {meta.columns.map((cm) => {
                const tc = testCols[cm.name];
                const trc = trainCols[cm.name];
                return (
                  <tr key={cm.name}>
                    <td>
                      <div className="col-name mono">{cm.name}</div>
                      <div className="col-about">{cm.about}</div>
                    </td>
                    <td>
                      <div className="col-type">{tc?.dtype === 'number' ? 'number' : 'text'}</div>
                      <Badge tone={roleTone(cm.role)}>{roleLabel(cm.role)}</Badge>
                    </td>
                    <td className="mono col-range">{rangeText(tc, tc?.dtype)}</td>
                    <td className="mono nowrap">
                      {trc?.missing ?? 0} / {tc?.missing ?? 0}
                    </td>
                    <td>
                      <span className={cx('action-chip', `tone-${cm.action_tone}`)}>{cm.action}</span>
                      <div className="col-why">{cm.why}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <SectionTitle sub="Five real rows from testing-master.csv — no cleaning, no encoding, exactly as they sit on disk.">
        A peek at the raw rows
      </SectionTitle>
      <Card className="table-card">
        <div className="table-wrap">
          <table className="data sample-table">
            <thead>
              <tr>
                {meta.columns.map((c) => (
                  <th key={c.name}>{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.sample.map((row, i) => (
                <tr key={i}>
                  {meta.columns.map((c) => (
                    <td key={c.name} className={c.role === 'categorical' || c.role === 'id' ? 'mono' : 'num mono'}>
                      {c.role === 'numeric' ? fixed(row[c.name], 0) : String(row[c.name])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <SectionTitle sub="Three findings worth pausing on. Guess first, then reveal.">What an engineer notices</SectionTitle>
      <div className="stack">
        <Reveal prompt="Training shows exactly 1 missing value in each of its 12 columns. What is actually going on — and what is the cheapest correct fix?">
          <p>
            Add it up: 12 missing cells = 1 row × 12 columns. One row is completely blank, and only in the training
            file. There is nothing to impute — dropping that single row loses no information and removes every null
            at once (<code>train.dropna(how=&quot;all&quot;)</code>). Filling it with zeros or column averages would
            invent a customer who does not exist.
          </p>
        </Reveal>
        <Reveal prompt={`The target is roughly balanced (about ${pct(train.churn.rate, 0)} churn in training, ${pct(test.churn.rate, 0)} in testing). Does that make accuracy a safe metric to optimise?`}>
          <p>
            Balance makes accuracy less misleading than in a 1-in-100 fraud problem — but it still hides everything
            that matters here: how many churners you catch (<b>recall</b>), how many false alarms you raise
            (<b>precision</b>), how well risk is ranked (<b>ROC-AUC</b>), and whether the errors land on the side
            that costs more money. A model that predicts “everyone churns” already gets {accLo}–{accHi}% accuracy.
          </p>
        </Reveal>
        <Reveal prompt="Check CustomerID and duplicate rows. Would either change how you model?">
          <p>
            <code>CustomerID</code> is unique on every row: it identifies a customer, it does not describe one. If
            you leave it in, a flexible model can memorise IDs and generalise to nobody — so drop it before
            modelling. Duplicate feature rows (ignoring the ID) are {train.duplicateRows} in training and{' '}
            {test.duplicateRows} in testing, so there is nothing to de-duplicate. One thing that <i>does</i> look
            suspicious: both files have 11 useful columns and no obvious junk — which makes the next stage's
            discovery more important.
          </p>
        </Reveal>
      </div>

      <Callout tone="blue" title="The takeaway from Stage 01">
        The data is clean enough that cleaning is not the hard part: drop one blank row and the ID column, cast{' '}
        <code>Churn</code> to integers, and move on. The hard part is deciding <i>what you are allowed to learn from</i>{' '}
        — which starts with trusting (or distrusting) the two files.
      </Callout>

      <Checkpoint
        id="inspect"
        question="Training has exactly 1 missing value in every one of its 12 columns. What is the right move?"
        options={[
          'Impute every column with its mean or mode.',
          'Drop the single fully blank row — the missingness is one empty line, not real missing data.',
          'Drop every column that contains a missing value.',
          'Fill the cells with 0 so the row can still be used.',
        ]}
        correct={1}
        explanation={`12 missing cells across 12 columns means the same row is missing from every column — one completely blank row. dropna() removes just that row (${int(train.rows)} → ${int(train.rows - (train.blankRows ?? 1))} rows) and loses nothing. Imputing would fabricate a customer.`}
        wrongHint="Add it up: 12 missing cells across 12 columns means each column is missing from the same row."
      />

      <PageNav current="inspect" />
    </div>
  );
}
