import { useEffect, useRef } from 'react';
import {
  ArrowUp,
  BookOpen,
  Database,
  FlaskConical,
  RotateCcw,
  Swords,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useLab } from '../state.jsx';
import { toast } from './interactive.jsx';
import { cx, int, pct } from '../lib/format.js';

/* ---------------------------------------------------------------------------
 * Boot screen (shown while /api/meta is loading or unreachable)
 * ------------------------------------------------------------------------- */
export function BootScreen({ error, onRetry }) {
  return (
    <div className="boot editorial-canvas site-boot">
      <div className="boot-mark" aria-hidden="true">
        <FlaskConical size={26} />
      </div>
      <div className="boot-name">Churn Lab</div>
      {error ? (
        <div className="boot-error">
          <p>{error}</p>
          <p className="muted">
            Start the backend from <code>backend/</code> with{' '}
            <code>venv\Scripts\python.exe -m uvicorn main:app --port 8000</code>, then retry.
          </p>
          <button type="button" className="site-btn primary" onClick={onRetry}>
            <RotateCcw size={15} /> Retry connection
          </button>
        </div>
      ) : (
        <div className="boot-loading" aria-label="Loading Churn Lab">
          <span className="boot-dot" />
          <span className="boot-dot" />
          <span className="boot-dot" />
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Reading progress bar (bottom edge of the sticky header)
 * ------------------------------------------------------------------------- */
function ReadingProgress() {
  const barRef = useRef(null);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = barRef.current;
      if (!el) return;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const p = max > 8 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      el.style.transform = `scaleX(${p.toFixed(4)})`;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div className="site-progress" aria-hidden="true">
      <span ref={barRef} className="site-progress-fill" />
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Shared sticky header: brand + Lab | Article toggle + row-count chip
 * ------------------------------------------------------------------------- */
export function SiteHeader({ page }) {
  const { overview } = useLab();
  const train = overview?.files?.train;
  const test = overview?.files?.test;

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <a className="site-brand" href="/" aria-label="Churn Lab — home">
          <span className="site-brand-mark" aria-hidden="true">
            <FlaskConical size={17} strokeWidth={2.2} />
          </span>
          <span className="site-brand-text">
            <span className="site-brand-name">Churn Lab</span>
            <span className="site-brand-tag mono">two churn CSVs</span>
          </span>
        </a>

        <nav className="site-toggle" aria-label="Primary">
          <a
            href="/"
            className={cx('site-toggle-link', page === 'lab' && 'is-active')}
            aria-current={page === 'lab' ? 'page' : undefined}
          >
            <Swords size={14} aria-hidden="true" />
            <span>Lab</span>
          </a>
          <a
            href="/article"
            className={cx('site-toggle-link', page === 'article' && 'is-active')}
            aria-current={page === 'article' ? 'page' : undefined}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>Article</span>
          </a>
        </nav>

        <div className="site-header-right">
          <span
            className="site-rows-chip mono"
            title={
              train && test
                ? `${int(train.rows)} training rows + ${int(test.rows)} test rows`
                : 'Rows in the two churn CSV files'
            }
          >
            <Database size={13} aria-hidden="true" />
            {train && test ? (
              <>
                <span className="site-rows-full">
                  {int(train.rows)} + {int(test.rows)} rows
                </span>
                <span className="site-rows-short">{int(train.rows + test.rows)} rows</span>
              </>
            ) : (
              <span className="site-shimmer site-shimmer-chip" aria-hidden="true" />
            )}
          </span>
        </div>
      </div>
      <ReadingProgress />
    </header>
  );
}

/* ---------------------------------------------------------------------------
 * Shared footer: snapshot data line + quick links
 * ------------------------------------------------------------------------- */
const FOOT_LINKS = [
  {
    title: 'Lab tests',
    links: [
      { href: '/#lab-race', label: '01 · Model race' },
      { href: '/#lab-cost', label: '02 · Threshold & cost' },
      { href: '/#lab-predict', label: '03 · Predictor' },
    ],
  },
  {
    title: 'Field notes',
    links: [
      { href: '/article#ch-drift', label: 'Two files, two rulebooks' },
      { href: '/article#ch-bins', label: 'The geometry fix' },
      { href: '/article#ch-mistakes', label: 'The split that lied' },
      { href: '/article#ch-differently', label: 'What I’d do differently' },
    ],
  },
];

export function SiteFooter({ page }) {
  const { overview, meta, state, settings, clearRuns } = useLab();
  const train = overview?.files?.train;
  const test = overview?.files?.test;
  const strategy = meta?.strategies?.find((s) => s.id === settings.strategy);
  const runCount = Object.keys(state.runs || {}).length;

  const onTop = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  };

  const onClearRuns = () => {
    clearRuns();
    toast('Cleared cached race runs', 'teal');
  };

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-top">
          <div className="site-footer-brand">
            <span className="site-brand-mark small" aria-hidden="true">
              <FlaskConical size={15} strokeWidth={2.2} />
            </span>
            <div>
              <b>Churn Lab</b>
              <p>
                {page === 'article'
                  ? 'Field notes from trying things on two real churn CSVs. Every number is served from the same precomputed snapshot.'
                  : 'Interactive tests on two real churn CSVs. The API serves results precomputed offline from both files.'}
              </p>
            </div>
          </div>

          <div className="site-footer-links">
            {FOOT_LINKS.map((group) => (
              <div className="site-footer-col" key={group.title}>
                <span className="site-footer-col-title mono">{group.title}</span>
                {group.links.map((l) => (
                  <a key={l.href} href={l.href} className="site-footer-link">
                    {l.label}
                  </a>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="site-footer-base">
          <span className="site-footer-data mono">
            train {train ? int(train.rows) : '…'} rows · test {test ? int(test.rows) : '…'} rows · churn{' '}
            {train && test ? `${pct(train.churn.rate)} / ${pct(test.churn.rate)}` : '…'} · strategy{' '}
            {strategy?.label || 'Clean cohort'}
            {runCount ? ` · ${runCount} cached runs` : ''}
          </span>
          <div className="site-footer-actions">
            {runCount ? (
              <button
                type="button"
                className="site-top-btn"
                onClick={onClearRuns}
                title="Forget race results stored in this browser and fetch fresh snapshots on the next run"
              >
                <Trash2 size={13} aria-hidden="true" /> Clear cached runs
              </button>
            ) : null}
            <button type="button" className="site-top-btn" onClick={onTop}>
              <ArrowUp size={13} aria-hidden="true" /> Back to top
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}

/* Small shared badge used by Lab test headers. */
export function PinNote({ children }) {
  return (
    <span className="lab-pin-note">
      <Wand2 size={12} aria-hidden="true" />
      {children}
    </span>
  );
}
