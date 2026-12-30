import { useRef, useState } from 'react';
import {
  Check,
  X,
  Eye,
  EyeOff,
  Lightbulb,
  AlertTriangle,
  Info,
  Sparkles,
  Loader2,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import { cx } from '../lib/format';
import { useLab, navigateTo } from '../state';
import { neighbours } from '../nav';
import { AnimatedNumber } from './interactive.jsx';

export function Card({ className, children, spotlight = false, ...rest }) {
  const ref = useRef(null);
  const onMove = spotlight
    ? (e) => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${e.clientX - r.left}px`);
        el.style.setProperty('--my', `${e.clientY - r.top}px`);
      }
    : undefined;
  return (
    <section ref={ref} onPointerMove={onMove} className={cx('card', spotlight && 'spotlight', className)} {...rest}>
      {children}
    </section>
  );
}

export function StageHeader({ num, kicker, title, lede, children }) {
  return (
    <header className="stage-head">
      <div className="eyebrow">
        <span className="eyebrow-num">{num}</span>
        <span>{kicker}</span>
      </div>
      <h2 className="stage-title">{title}</h2>
      {lede ? <div className="stage-lede">{lede}</div> : null}
      {children}
    </header>
  );
}

export function SectionTitle({ children, sub, right }) {
  return (
    <div className="section-title-row">
      <div>
        <h2 className="section-title">{children}</h2>
        {sub ? <p className="section-sub">{sub}</p> : null}
      </div>
      {right ? <div className="section-right">{right}</div> : null}
    </div>
  );
}

export function Badge({ tone = 'slate', children, dot = false, className }) {
  return (
    <span className={cx('badge', `tone-${tone}`, className)}>
      {dot ? <span className="badge-dot" /> : null}
      {children}
    </span>
  );
}

const CALLOUT_ICONS = {
  teal: Lightbulb,
  blue: Info,
  amber: AlertTriangle,
  rose: AlertTriangle,
  violet: Sparkles,
  slate: Info,
};

export function Callout({ tone = 'teal', title, children, icon, className }) {
  const Icon = icon || CALLOUT_ICONS[tone] || Info;
  return (
    <div className={cx('callout', `tone-${tone}`, className)}>
      <div className="callout-icon">
        <Icon size={17} strokeWidth={2} />
      </div>
      <div className="callout-main">
        {title ? <div className="callout-title">{title}</div> : null}
        <div className="callout-body">{children}</div>
      </div>
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone = 'slate',
  icon: Icon,
  className,
  count,
  countDecimals = 0,
  countSuffix = '',
  countFormat,
}) {
  return (
    <div className={cx('stat', `tone-${tone}`, className)}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon ? <Icon size={15} className="stat-icon" /> : null}
      </div>
      <div className="stat-value">
        {count != null ? (
          <AnimatedNumber value={count} decimals={countDecimals} suffix={countSuffix} format={countFormat} />
        ) : (
          value
        )}
      </div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}

export function Reveal({ prompt = 'Pause and think before revealing.', label = 'Reveal the finding', children, tone = 'teal' }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cx('reveal', open && 'open', `tone-${tone}`)}>
      <div className="reveal-prompt">
        <div className="reveal-prompt-text">
          <span className="reveal-kicker">Think it through</span>
          <span>{prompt}</span>
        </div>
        <button type="button" className="btn ghost small" onClick={() => setOpen((v) => !v)}>
          {open ? <EyeOff size={14} /> : <Eye size={14} />}
          {open ? 'Hide' : label}
        </button>
      </div>
      {open ? <div className="reveal-body">{children}</div> : null}
    </div>
  );
}

export function Checkpoint({ id, question, options, correct, explanation, wrongHint }) {
  const { state, setCheckpoint } = useLab();
  const saved = state.checkpoints[id];
  const locked = !!saved?.correct;
  const [picked, setPicked] = useState(locked ? saved.choice : null);

  const choose = (i) => {
    if (locked || picked !== null) return;
    setPicked(i);
    const isCorrect = i === correct;
    setCheckpoint(id, {
      choice: i,
      correct: isCorrect,
      attempts: (saved?.attempts || 0) + 1,
    });
  };

  const retry = () => setPicked(null);
  const isCorrectPick = picked === correct;

  return (
    <section className={cx('checkpoint', locked && 'solved')}>
      <div className="cp-head">
        <span className="cp-tag">
          <ShieldCheck size={14} /> Check yourself
        </span>
        <span className={cx('cp-status', locked ? 'ok' : picked !== null ? (isCorrectPick ? 'ok' : 'bad') : '')}>
          {locked ? 'Solved' : picked !== null ? (isCorrectPick ? 'Correct' : 'Not yet') : 'One question'}
        </span>
      </div>
      <div className="cp-q">{question}</div>
      <div className="cp-options" role="list">
        {options.map((opt, i) => {
          const stateClass =
            picked === null
              ? ''
              : picked === i
                ? isCorrectPick
                  ? 'correct'
                  : 'wrong'
                : locked && i === correct
                  ? 'correct dim'
                  : picked !== null && isCorrectPick && i === correct
                    ? 'correct'
                    : 'muted';
          return (
            <button
              key={i}
              type="button"
              role="listitem"
              className={cx('cp-option', stateClass)}
              onClick={() => choose(i)}
              disabled={locked || picked !== null}
            >
              <span className="cp-key">{String.fromCharCode(65 + i)}</span>
              <span className="cp-text">{opt}</span>
              {picked === i && isCorrectPick ? <Check size={16} className="cp-mark" /> : null}
              {picked === i && !isCorrectPick ? <X size={16} className="cp-mark" /> : null}
            </button>
          );
        })}
      </div>
      {picked !== null && isCorrectPick ? (
        <div className="cp-feedback ok">
          <Check size={16} />
          <div>{explanation}</div>
        </div>
      ) : null}
      {picked !== null && !isCorrectPick ? (
        <div className="cp-feedback bad">
          <div className="cp-feedback-row">
            <X size={16} />
            <div>{wrongHint || 'Not quite. Re-read the evidence above and try again.'}</div>
          </div>
          <button type="button" className="btn ghost small" onClick={retry}>
            <RotateCcw size={14} /> Try again
          </button>
        </div>
      ) : null}
      {locked && picked === null ? (
        <div className="cp-feedback ok">
          <Check size={16} />
          <div>{explanation}</div>
        </div>
      ) : null}
    </section>
  );
}

export function Spinner({ size = 16 }) {
  return <Loader2 size={size} className="spin" />;
}

export function Loading({ label = 'Working…', sub }) {
  return (
    <div className="loading-box">
      <Spinner size={20} />
      <div>
        <div className="loading-label">{label}</div>
        {sub ? <div className="loading-sub">{sub}</div> : null}
      </div>
    </div>
  );
}

export function ErrorNote({ error, onRetry, title = 'Something went wrong' }) {
  return (
    <div className="error-note">
      <AlertTriangle size={17} />
      <div className="error-main">
        <div className="error-title">{title}</div>
        <div className="error-text">{typeof error === 'string' ? error : error?.message || 'Unknown error'}</div>
      </div>
      {onRetry ? (
        <button type="button" className="btn ghost small" onClick={onRetry}>
          <RotateCcw size={14} /> Retry
        </button>
      ) : null}
    </div>
  );
}

export function CodeBlock({ children, className }) {
  return (
    <pre className={cx('code-block', className)}>
      <code>{children}</code>
    </pre>
  );
}

export function PageNav({ current }) {
  const { prev, next } = neighbours(current);
  return (
    <nav className="page-nav">
      {prev ? (
        <button type="button" className="page-nav-btn prev" onClick={() => navigateTo(prev.id)}>
          <ChevronLeft size={16} />
          <span>
            <small>Previous</small>
            <b>
              {prev.num} · {prev.nav}
            </b>
          </span>
        </button>
      ) : (
        <span />
      )}
      {next ? (
        <button type="button" className="page-nav-btn next" onClick={() => navigateTo(next.id)}>
          <span>
            <small>Next stage</small>
            <b>
              {next.num} · {next.nav}
            </b>
          </span>
          <ChevronRight size={16} />
        </button>
      ) : null}
    </nav>
  );
}

export function MiniBar({ value, tone = 'teal' }) {
  const width = Math.max(0, Math.min(1, Number(value) || 0)) * 100;
  return (
    <div className="minibar">
      <div className={cx('minibar-fill', `tone-${tone}`)} style={{ width: `${width}%` }} />
    </div>
  );
}

export function Segmented({ options, value, onChange, size = 'md' }) {
  return (
    <div className={cx('seg', `seg-${size}`)}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={cx('seg-btn', value === opt.value && 'active')}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
