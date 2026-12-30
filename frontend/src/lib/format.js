// Small formatting + reasoning helpers shared across stages.

export const cx = (...parts) => parts.filter(Boolean).join(' ');

export function pct(x, digits = 1) {
  if (x == null || Number.isNaN(Number(x))) return '—';
  return `${(Number(x) * 100).toFixed(digits)}%`;
}

export function fixed(x, digits = 4) {
  if (x == null || Number.isNaN(Number(x))) return '—';
  return Number(x).toFixed(digits);
}

export function signed(x, digits = 4) {
  if (x == null || Number.isNaN(Number(x))) return '—';
  const n = Number(x);
  return `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`;
}

export function pp(x, digits = 2) {
  // probability delta -> percentage points with sign
  if (x == null || Number.isNaN(Number(x))) return '—';
  const v = Number(x) * 100;
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  return `${sign}${Math.abs(v).toFixed(digits)} pp`;
}

export function num(x, digits = 2) {
  if (x == null || Number.isNaN(Number(x))) return '—';
  return Number(x).toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export function int(x) {
  if (x == null) return '—';
  return Number(x).toLocaleString();
}

export function round5(x) {
  return Math.round(Number(x) * 1e5) / 1e5;
}

export function kbSize(kb) {
  if (kb == null) return '—';
  if (kb >= 1024) return `${(kb / 1024).toFixed(kb >= 10240 ? 1 : 2)} MB`;
  if (kb >= 100) return `${Math.round(kb)} KB`;
  return `${Number(kb).toFixed(1)} KB`;
}

export function ms(x) {
  if (x == null) return '—';
  if (x >= 10) return `${Number(x).toFixed(1)} ms`;
  return `${Number(x).toFixed(2)} ms`;
}

// A frontend-friendly signature for the "shape" of an experiment config
// (everything except which model is being fit).
export function settingsSig(settings) {
  return [
    settings.strategy,
    [...settings.features].sort().join('+') || 'raw',
    settings.binNumeric ? 'bins' : 'nobins',
  ].join('|');
}

export function runKey(settings, model) {
  return `${settingsSig(settings)}::${model}`;
}

export function makeCfg(settings, overrides = {}) {
  return { ...settings, ...overrides };
}

// The winner is decided the way an engineer would: highest validation ROC-AUC
// first; if two scores tie at 5 decimal places, prefer lower single-row
// latency, then the smaller artifact.
export function pickWinner(settings, runs) {
  const sig = settingsSig(settings);
  const candidates = Object.entries(runs)
    .filter(([key]) => key.startsWith(`${sig}::`))
    .map(([, run]) => run)
    .filter((run) => run && run.metrics && run.metrics.roc_auc?.mean != null);
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const aucDiff = round5(b.metrics.roc_auc.mean) - round5(a.metrics.roc_auc.mean);
    if (aucDiff !== 0) return aucDiff;
    const aucExact = (b.metrics.roc_auc.mean ?? 0) - (a.metrics.roc_auc.mean ?? 0);
    if (Math.abs(aucExact) > 1e-9) return aucExact;
    if ((a.latencyMs ?? 1e9) !== (b.latencyMs ?? 1e9)) return (a.latencyMs ?? 1e9) - (b.latencyMs ?? 1e9);
    return (a.artifactKB ?? 1e12) - (b.artifactKB ?? 1e12);
  });
  const winner = candidates[0];
  const runnerUp = candidates.find((c) => c.model.id !== winner.model.id) || null;
  return { winner, runnerUp };
}

export function gapTone(gap) {
  const g = Math.abs(Number(gap) || 0);
  if (g < 0.01) return 'teal';
  if (g < 0.05) return 'amber';
  return 'rose';
}

export function gapLabel(gap) {
  const g = Math.abs(Number(gap) || 0);
  if (g < 0.01) return 'Healthy';
  if (g < 0.05) return 'Watch';
  return 'Overfitting / drift';
}

export function riskBand(p) {
  if (p == null) return { key: 'na', label: '—', tone: 'slate' };
  if (p < 0.35) return { key: 'low', label: 'Low risk', tone: 'teal' };
  if (p < 0.6) return { key: 'elevated', label: 'Elevated risk', tone: 'amber' };
  return { key: 'high', label: 'High risk', tone: 'rose' };
}

export function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}
