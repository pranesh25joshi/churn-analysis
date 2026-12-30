import { FlaskConical, Check } from 'lucide-react';
import { STAGES } from '../nav';
import { useLab, navigateTo } from '../state';
import { cx } from '../lib/format';

const GROUPS = ['Diagnose', 'Build', 'Decide', 'Ship'];

export default function Sidebar({ route }) {
  const { state } = useLab();
  const done = STAGES.filter((s) => state.checkpoints[s.id]?.correct).length;

  return (
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => navigateTo('brief')}>
        <span className="brand-mark">
          <FlaskConical size={18} strokeWidth={2.2} />
        </span>
        <span className="brand-text">
          <span className="brand-name">Churn Lab</span>
          <span className="brand-tag">Think like an ML engineer</span>
        </span>
      </button>

      <nav className="nav" aria-label="Lab stages">
        {GROUPS.map((group) => (
          <div className="nav-group" key={group}>
            <div className="nav-group-label">{group}</div>
            {STAGES.filter((s) => s.group === group).map((s) => {
              const ok = !!state.checkpoints[s.id]?.correct;
              const active = route === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={cx('nav-item', active && 'active', ok && 'done')}
                  onClick={() => navigateTo(s.id)}
                  aria-current={active ? 'page' : undefined}
                >
                  <span className="nav-num">{s.num}</span>
                  <span className="nav-title">{s.nav}</span>
                  <span className="nav-status">{ok ? <Check size={13} strokeWidth={2.6} /> : null}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className="side-progress">
          <div className="side-progress-top">
            <span>Checkpoints solved</span>
            <b>
              {done} / {STAGES.length}
            </b>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${(done / STAGES.length) * 100}%` }} />
          </div>
        </div>
        <p className="side-note">Every chart and score is computed live from the two CSV files.</p>
      </div>
    </aside>
  );
}
