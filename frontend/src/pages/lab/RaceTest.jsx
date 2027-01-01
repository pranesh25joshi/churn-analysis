import { useState } from 'react';
import {
  Check,
  Crown,
  Database,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Trophy,
} from 'lucide-react';
import { useLab } from '../../state.jsx';
import { toast } from '../../components/interactive.jsx';
import { cx, fixed, gapTone, kbSize, ms, pct } from '../../lib/format.js';

export default function RaceTest() {
  const {
    meta,
    settings,
    state,
    currentRuns,
    winnerInfo,
    ratioOrder,
    setStrategy,
    toggleFeature,
    setBinNumeric,
    runModel,
  } = useLab();
  const [pending, setPending] = useState({});
  const [runningAll, setRunningAll] = useState(false);

  const models = meta.arenaModels;
  const strategies = meta.strategies;
  const engine = meta.engineered || [];
  const ratios = ratioOrder.map((id) => engine.find((e) => e.id === id) || { id, label: id });
  const strategyLabel = strategies.find((s) => s.id === settings.strategy)?.label || settings.strategy;
  const winner = winnerInfo?.winner || null;
  const busy = runningAll || Object.keys(pending).length > 0;
  const modelName = (id) => models.find((m) => m.id === id)?.short || id;

  const runOne = async (id) => {
    setPending((p) => ({ ...p, [id]: true }));
    try {
      await runModel(settings, id);
      return true;
    } catch (err) {
      toast(`${modelName(id)} failed: ${err.message}`, 'rose');
      return false;
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[id];
        return next;
      });
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    let failures = 0;
    for (const m of models) {
      // runModel resolves instantly when this config+model is already cached.
      // eslint-disable-next-line no-await-in-loop
      const ok = await runOne(m.id);
      if (!ok) failures += 1;
    }
    setRunningAll(false);
    if (failures) {
      toast(`${models.length - failures} of ${models.length} models loaded — ${failures} failed`, 'rose');
    } else {
      toast('Race complete — leaderboard updated', 'teal');
    }
  };

  const doneCount = models.filter((m) => !!currentRuns[m.id]).length;
  const allDone = models.length > 0 && doneCount === models.length;

  return (
    <section id="lab-race" className="lab-test glass-node" aria-labelledby="lab-race-title">
      <header className="lab-test-head">
        <div className="lab-test-kicker mono">
          <span>Test 01</span>
          <span className="lab-test-dot" aria-hidden="true" />
          <span>Model race</span>
        </div>
        <div className="lab-test-head-row">
          <div>
            <h3 id="lab-race-title" className="lab-test-title">
              Change the setup, then race six models on cross-validation.
            </h3>
            <p className="lab-test-lede">
              Every row loads a stored 5-fold CV result for the settings you pick below. The winner is the highest
              mean ROC-AUC; exact ties go to lower single-row latency, then the smaller artifact on disk.
            </p>
          </div>
          <div className="lab-test-actions">
            <span className="lab-test-progress mono" role="status" aria-live="polite">
              {doneCount} / {models.length} run
            </span>
            <button
              type="button"
              className="lab-btn primary"
              onClick={runAll}
              disabled={busy || allDone}
              title={allDone ? 'All models loaded for this setup — clear cached runs in the footer to re-fetch' : undefined}
            >
              {runningAll ? (
                <>
                  <span className="lab-spinner" aria-hidden="true" /> Racing…
                </>
              ) : allDone ? (
                <>
                  <Check size={14} aria-hidden="true" /> All {models.length} run
                </>
              ) : (
                <>
                  <Play size={14} aria-hidden="true" /> Run all models
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <div className="lab-config" aria-label="Race settings">
        <div className="lab-config-group">
          <span className="lab-config-label mono">
            <Database size={12} aria-hidden="true" /> Training data
          </span>
          <div className="lab-pills" role="group" aria-label="Training strategy">
            {strategies.map((s) => (
              <button
                key={s.id}
                type="button"
                className={cx('lab-pill', settings.strategy === s.id && 'is-active')}
                aria-pressed={settings.strategy === s.id}
                disabled={busy}
                title={s.summary}
                onClick={() => setStrategy(s.id)}
              >
                {s.label}
                {s.recommended ? <span className="lab-pill-star" aria-hidden="true">★</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div className="lab-config-group">
          <span className="lab-config-label mono">
            <SlidersHorizontal size={12} aria-hidden="true" /> Ratio features
          </span>
          <div className="lab-pills" role="group" aria-label="Ratio features">
            {ratios.map((r) => {
              const on = settings.features.includes(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  className={cx('lab-pill', on && 'is-active')}
                  aria-pressed={on}
                  disabled={busy}
                  title={`${r.formula || r.id} — ${r.hypothesis || ''}`}
                  onClick={() => toggleFeature(r.id)}
                >
                  {r.label || r.id}
                </button>
              );
            })}
            <span className="lab-pills-note mono">
              {settings.features.length ? `${settings.features.length} on` : 'raw only'}
            </span>
          </div>
        </div>

        <div className="lab-config-group lab-config-inline">
          <span className="lab-config-label mono">
            <RotateCcw size={12} aria-hidden="true" /> Geometry
          </span>
          <div className="lab-switch-row">
            <button
              type="button"
              role="switch"
              aria-checked={settings.binNumeric}
              aria-label="Threshold bins for numeric features"
              className={cx('lab-switch', settings.binNumeric && 'is-on')}
              disabled={busy}
              onClick={() => setBinNumeric(!settings.binNumeric)}
            >
              <span className="lab-switch-knob" />
            </button>
            <span className="lab-switch-text">
              Threshold bins <small className="mono">KBinsDiscretizer</small>
            </span>
          </div>
        </div>
      </div>

      <div className="lab-race-summary">
        <span className="lab-summary-chip mono">
          {strategyLabel} · {settings.features.length ? `${settings.features.length} ratios` : 'raw features'} ·{' '}
          {settings.binNumeric ? 'bins on' : 'no bins'}
        </span>
        {winner ? (
          <span className="lab-winner-line">
            <Trophy size={13} aria-hidden="true" /> Current leader:{' '}
            <b>{winner.model.name}</b>{' '}
            <span className="mono">
              AUC {fixed(winner.metrics.roc_auc.mean, 4)} ± {fixed(winner.metrics.roc_auc.std, 4)}
            </span>
          </span>
        ) : (
          <span className="lab-winner-line lab-muted">
            No runs yet for this setup — run one model or all six.
          </span>
        )}
      </div>

      <div className="lab-table-wrap" role="region" aria-label="Model race leaderboard" tabIndex={0}>
        <table className="lab-table lab-race-table">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">CV ROC-AUC</th>
              <th scope="col" className="num">F1</th>
              <th scope="col" className="num">Recall</th>
              <th scope="col" className="num">Precision</th>
              <th scope="col" className="num">
                <Timer size={12} aria-hidden="true" /> Latency
              </th>
              <th scope="col" className="num">Artifact</th>
              <th scope="col" className="num">Train − CV</th>
              <th scope="col" className="num">Run</th>
            </tr>
          </thead>
          <tbody>
            {models.map((m) => {
              const run = currentRuns[m.id];
              const isWinner = !!run && winner?.model?.id === m.id;
              const isPending = !!pending[m.id];
              const auc = run?.metrics?.roc_auc;
              const barWidth = auc ? Math.min(100, Math.max(4, ((auc.mean - 0.8) / 0.2) * 100)) : 0;
              return (
                <tr key={m.id} className={cx(isWinner && 'is-winner', !run && 'is-empty')}>
                  <th scope="row" className="lab-model-cell">
                    <span className={cx('lab-model-dot', `is-${m.tone}`)} aria-hidden="true" />
                    <span className="lab-model-text">
                      <span className="lab-model-name">
                        {m.short}
                        {isWinner ? (
                          <span className="lab-crown" title="Race winner">
                            <Crown size={12} aria-hidden="true" /> winner
                          </span>
                        ) : null}
                      </span>
                      <span className="lab-model-role">
                        {m.name} · {m.role}
                      </span>
                    </span>
                  </th>
                  <td className="lab-auc-cell">
                    {run && auc ? (
                      <>
                        <div className="lab-auc-nums mono">
                          <b>{fixed(auc.mean, 4)}</b>
                          <span>± {fixed(auc.std, 4)}</span>
                        </div>
                        <div
                          className={cx('lab-auc-bar', isWinner && 'is-winner')}
                          title={`CV ROC-AUC ${fixed(auc.mean, 4)} ± ${fixed(auc.std, 4)} (bar scale 0.80 → 1.00)`}
                        >
                          <span style={{ width: `${barWidth}%` }} />
                        </div>
                      </>
                    ) : (
                      <span className="lab-dash">—</span>
                    )}
                  </td>
                  <td className="num mono">{run ? pct(run.metrics.f1.mean, 1) : <span className="lab-dash">—</span>}</td>
                  <td className="num mono">{run ? pct(run.metrics.recall.mean, 1) : <span className="lab-dash">—</span>}</td>
                  <td className="num mono">
                    {run ? pct(run.metrics.precision.mean, 1) : <span className="lab-dash">—</span>}
                  </td>
                  <td className="num mono">{run ? ms(run.latencyMs) : <span className="lab-dash">—</span>}</td>
                  <td className="num mono">{run ? kbSize(run.artifactKB) : <span className="lab-dash">—</span>}</td>
                  <td className="num mono">
                    {run ? (
                      <span
                        className={`txt-${gapTone(run.overfitGap)}`}
                        title={`Train AUC ${fixed(run.trainMetrics?.roc_auc, 4)} vs CV ${fixed(auc?.mean, 4)}`}
                      >
                        {fixed(run.overfitGap, 4)}
                      </span>
                    ) : (
                      <span className="lab-dash">—</span>
                    )}
                  </td>
                  <td className="num">
                    {run ? (
                      <span className="lab-run-done" title="Stored in this browser for this setup">
                        <Check size={13} aria-hidden="true" /> done
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="lab-btn small"
                        disabled={busy}
                        onClick={() => runOne(m.id)}
                      >
                        {isPending ? (
                          <>
                            <span className="lab-spinner" aria-hidden="true" /> …
                          </>
                        ) : (
                          <>
                            <Play size={12} aria-hidden="true" /> Run
                          </>
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="lab-footnote">
        Bar scale runs from 0.80 to 1.00 AUC so differences stay visible. Runs are cached per setup in this browser
        ({Object.keys(state.runs || {}).length} total stored; <b>Clear cached runs</b> in the footer re-fetches them);
        changing a pill switches to that setup’s own runs. A different training strategy changes the dataset itself —
        expect the whole table to move.
      </p>
    </section>
  );
}
