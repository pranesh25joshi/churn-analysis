import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, X, Info, ChevronDown } from 'lucide-react';
import { cx } from '../lib/format';

/* ---------------------------------------------------------------------------
 * Glossary + <Term>: inline, dotted-underline terms that open an interactive
 * popover on hover, focus or click (click pins it; Esc / outside click closes).
 * ------------------------------------------------------------------------- */
export const GLOSSARY = {
  rocAuc: {
    title: 'ROC-AUC',
    body: 'Probability that a random churner gets a higher risk score than a random stayer. 0.5 = coin flip, 1.0 = perfect ranking. It measures ranking quality across every threshold at once.',
    formula: 'AUC = P(score(churner) > score(stayer))',
  },
  recall: {
    title: 'Recall (sensitivity)',
    body: 'Of all customers who really churned, the share your model flagged. Low recall = missed churners walking out the door.',
    formula: 'TP / (TP + FN)',
  },
  precision: {
    title: 'Precision',
    body: 'Of everyone you flagged as a churn risk, the share who actually churned. Low precision = wasting retention offers on loyal customers.',
    formula: 'TP / (TP + FP)',
  },
  f1: {
    title: 'F1 score',
    body: 'Harmonic mean of precision and recall — one number that punishes ignoring either side. Only meaningful after a threshold is chosen.',
    formula: '2 · (precision · recall) / (precision + recall)',
  },
  overfitting: {
    title: 'Overfitting (variance)',
    body: 'The model memorises quirks of the training data, so the training score is much better than validation. Cures: simpler model, stronger regularisation, more data.',
  },
  underfitting: {
    title: 'Underfitting (bias)',
    body: 'The model is too simple to express the pattern. Training and validation scores are both mediocre and close together — the gap is small, the ceiling is low.',
  },
  calibration: {
    title: 'Calibration',
    body: 'Do predicted probabilities match reality? Among customers scored 0.80, about 80 in 100 should actually churn. A model can rank well (high AUC) and still be badly calibrated.',
  },
  threshold: {
    title: 'Decision threshold',
    body: 'The probability cut-off that turns a risk score into a yes/no decision. It is a business lever chosen from the cost of mistakes, not a law of nature.',
  },
  drift: {
    title: 'Concept drift',
    body: 'The relationship between features and the label changes — over time, or (as here) between two cohorts. Patterns learned on one no longer hold on the other.',
  },
  leakage: {
    title: 'Data leakage',
    body: 'Information from outside the training fold — validation rows, the target, or the future — sneaks into fitting. It inflates scores and collapses in production.',
  },
  pipeline: {
    title: 'Pipeline',
    body: 'One estimator chaining preprocessing and model. Cross-validation clones it and refits every scaler, encoder and model on each training fold only — that is what prevents leakage.',
  },
  cv: {
    title: 'K-fold cross-validation',
    body: 'Split the training pool into K folds. Train on K−1, validate on the held-out fold, rotate until every row was validated once, then average. More stable than one lucky split.',
  },
  permutation: {
    title: 'Permutation importance',
    body: 'Shuffle one feature’s values in the validation data and measure how much ROC-AUC drops. Model-agnostic and in original units — but correlated features can share credit.',
  },
  adversarial: {
    title: 'Adversarial validation',
    body: 'Train a classifier to distinguish training rows from test rows using features only. AUC ≈ 0.5 means the files look alike; high AUC means the inputs drifted.',
  },
  stratified: {
    title: 'Stratified split',
    body: 'A random split that keeps the target’s class balance the same in train and holdout as in the full data.',
  },
  brier: {
    title: 'Brier score',
    body: 'Mean squared difference between predicted probability and actual outcome (0/1). Lower is better; it rewards being both confident and correct.',
  },
  earlyStopping: {
    title: 'Early stopping',
    body: 'Boosting adds trees one by one. Training stops when the internal validation score stops improving, preventing the ensemble from over-fitting.',
  },
  quantileBins: {
    title: 'Quantile bins',
    body: 'Cut a numeric column into buckets that each hold roughly the same number of rows, then one-hot encode the buckets. Gives linear models step-shaped features.',
  },
};

export function PopoverPortal({ anchorRef, title, children, onClose }) {
  const popRef = useRef(null);
  const [style, setStyle] = useState({ top: 0, left: 0, visibility: 'hidden' });

  useLayoutEffect(() => {
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      const p = popRef.current?.getBoundingClientRect();
      if (!a || !p) return;
      const pad = 10;
      let left = a.left + a.width / 2 - p.width / 2;
      left = Math.max(pad, Math.min(window.innerWidth - p.width - pad, left));
      let top = a.bottom + 10;
      if (top + p.height > window.innerHeight - pad) top = Math.max(pad, a.top - p.height - 10);
      setStyle({ top, left, visibility: 'visible' });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef]);

  useEffect(() => {
    const onDown = (e) => {
      if (popRef.current?.contains(e.target) || anchorRef.current?.contains(e.target)) return;
      onClose();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchorRef, onClose]);

  return createPortal(
    <div ref={popRef} className="popover" style={{ position: 'fixed', ...style }} role="tooltip">
      <div className="popover-head">
        <span className="popover-title">{title}</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={13} />
        </button>
      </div>
      <div className="popover-body">{children}</div>
    </div>,
    document.body,
  );
}

export function Term({ id, children }) {
  const def = GLOSSARY[id];
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const wrapRef = useRef(null);
  const timer = useRef(null);

  const close = useCallback(() => {
    setOpen(false);
    setPinned(false);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!def) return <>{children}</>;

  return (
    <span className="term-wrap">
      <button
        type="button"
        ref={wrapRef}
        className={cx('term', open && 'open')}
        aria-expanded={open}
        onClick={() => {
          setPinned((p) => {
            const next = !p;
            setOpen(next);
            return next;
          });
        }}
        onMouseEnter={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setOpen(true), 120);
        }}
        onMouseLeave={() => {
          clearTimeout(timer.current);
          if (!pinned) timer.current = setTimeout(() => setOpen(false), 140);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (!pinned) setOpen(false);
        }}
      >
        {children}
        <Info size={11} className="term-icon" />
      </button>
      {open ? (
        <PopoverPortal anchorRef={wrapRef} title={def.title} onClose={close}>
          <p>{def.body}</p>
          {def.formula ? <code className="popover-formula">{def.formula}</code> : null}
        </PopoverPortal>
      ) : null}
    </span>
  );
}

/* ---------------------------------------------------------------------------
 * <HoverPreview>: wraps any trigger and renders a cursor-following preview
 * card (position: fixed, pointer-events: none) while hovering. The preview
 * stays inside the viewport near the pointer. Disabled on touch devices.
 * ------------------------------------------------------------------------- */
export function HoverPreview({ preview, children, className, block = false, as: Tag = 'span' }) {
  const [pos, setPos] = useState(null);
  const frame = useRef(0);
  const canHover = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;

  const onMove = (e) => {
    if (!canHover) return;
    const x = e.clientX;
    const y = e.clientY;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const W = 280;
      const H = 170;
      const left = x + 18 + W > window.innerWidth - 8 ? x - W - 16 : x + 18;
      const top = y + 16 + H > window.innerHeight - 8 ? Math.max(8, y - H - 12) : y + 16;
      setPos({ left: Math.max(8, left), top });
    });
  };
  const hide = () => {
    cancelAnimationFrame(frame.current);
    setPos(null);
  };

  return (
    <Tag
      className={cx('has-preview', block && 'preview-block', className)}
      onPointerEnter={onMove}
      onPointerMove={onMove}
      onPointerLeave={hide}
      onPointerCancel={hide}
    >
      {children}
      {pos && preview
        ? createPortal(
            <div className="cursor-preview" style={{ left: pos.left, top: pos.top }}>
              {typeof preview === 'function' ? preview() : preview}
            </div>,
            document.body,
          )
        : null}
    </Tag>
  );
}

/* ---------------------------------------------------------------------------
 * <Spotlight>: pointer-tracking radial highlight for cards and tiles.
 * ------------------------------------------------------------------------- */
export function Spotlight({ children, className, as: Tag = 'div', ...rest }) {
  const ref = useRef(null);
  const onMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return (
    <Tag ref={ref} className={cx('spotlight', className)} onPointerMove={onMove} {...rest}>
      {children}
    </Tag>
  );
}

/* ---------------------------------------------------------------------------
 * <AnimatedNumber>: counts smoothly to a numeric value (respects reduced
 * motion). Used in stat tiles so numbers feel alive when a run completes.
 * ------------------------------------------------------------------------- */
export function AnimatedNumber({ value, decimals = 0, suffix = '', prefix = '', duration = 650, format }) {
  const [display, setDisplay] = useState(value ?? 0);
  const fromRef = useRef(value ?? 0);
  const rafRef = useRef(0);

  useEffect(() => {
    const target = Number(value);
    if (value == null || Number.isNaN(target)) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const from = Number(fromRef.current) || 0;
    if (reduce || from === target) {
      fromRef.current = target;
      setDisplay(target);
      return undefined;
    }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (target - from) * eased;
      setDisplay(current);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, duration]);

  if (value == null) return <>—</>;
  return <span className="tnum">{format ? format(display) : `${prefix}${Number(display).toFixed(decimals)}${suffix}`}</span>;
}

/* ---------------------------------------------------------------------------
 * Toasts — tiny non-blocking confirmations (e.g. "run complete · cached").
 * ------------------------------------------------------------------------- */
export function toast(message, tone = 'teal') {
  window.dispatchEvent(
    new CustomEvent('lab-toast', { detail: { message, tone, id: `${Date.now()}-${Math.random()}` } }),
  );
}

export function ToastHost() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const onToast = (e) => {
      const item = e.detail;
      setItems((prev) => [...prev.slice(-2), item]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((i) => i.id !== item.id));
      }, 3400);
    };
    window.addEventListener('lab-toast', onToast);
    return () => window.removeEventListener('lab-toast', onToast);
  }, []);

  if (!items.length) return null;
  return createPortal(
    <div className="toast-host" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={cx('toast', `tone-${item.tone}`)}>
          <Check size={14} />
          <span>{item.message}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/* ---------------------------------------------------------------------------
 * <CopyButton>: copy text with a satisfying "Copied" microinteraction.
 * ------------------------------------------------------------------------- */
export function CopyButton({ text, label = 'Copy', className }) {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button type="button" className={cx('btn ghost small copy-btn', copied && 'copied', className)} onClick={onCopy}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? 'Copied!' : label}
    </button>
  );
}

/* ---------------------------------------------------------------------------
 * <Disclosure>: accessible collapsible panel with animated chevron.
 * ------------------------------------------------------------------------- */
export function Disclosure({ label, children, defaultOpen = false, className, hint }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cx('disclosure', open && 'open', className)}>
      <button type="button" className="disclosure-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="disclosure-label">{label}</span>
        {hint ? <span className="disclosure-hint">{hint}</span> : null}
        <ChevronDown size={15} className="disclosure-chev" />
      </button>
      <div className="disclosure-grid">
        <div className="disclosure-inner">{children}</div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * <HoverTile>: hover / focus reveal tile — the tile lifts, and a secondary
 * layer slides in with a short "so what" line. Keyboard accessible.
 * ------------------------------------------------------------------------- */
export function HoverTile({ title, main, reveal, tone = 'teal', icon: Icon }) {
  return (
    <div className={cx('hover-tile', `tone-${tone}`)} tabIndex={0}>
      <div className="hover-tile-shine" />
      <div className="hover-tile-top">
        {Icon ? (
          <span className="hover-tile-icon">
            <Icon size={16} />
          </span>
        ) : null}
        <span className="hover-tile-title">{title}</span>
      </div>
      <div className="hover-tile-main">{main}</div>
      <div className="hover-tile-reveal">
        <span>{reveal}</span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * <Switch>: sliding microinteraction toggle.
 * ------------------------------------------------------------------------- */
export function Switch({ checked, onChange, label, id }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx('switch', checked && 'on')}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}
