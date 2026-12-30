import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api, configBody } from './api';
import { pickWinner, runKey, settingsSig } from './lib/format';
import { STAGE_IDS } from './nav';

const STORAGE_KEY = 'churnlab-v1';

const DEFAULT_RATIOS = ['spend_per_month', 'support_calls_per_month', 'delay_per_usage'];

const DEFAULTS = {
  settings: {
    strategy: 'clean_cohort',
    features: [...DEFAULT_RATIOS],
    binNumeric: false,
  },
  runs: {}, // runKey(settings, model) -> experiment payload
  inspectModels: {}, // settings signature -> model id used on Error/Threshold pages
  predictModels: {}, // settings signature -> model id used on Predict page
  thresholds: {}, // settings signature -> last threshold explored
  costs: { fn: 500, fp: 50 },
  constraints: { latency: true, scale: true, probabilities: true },
  checkpoints: {}, // stage id -> { choice, correct, attempts }
  probeModel: 'logreg',
};

function loadInitial() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULTS,
      ...parsed,
      settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) },
      costs: { ...DEFAULTS.costs, ...(parsed.costs || {}) },
      constraints: { ...DEFAULTS.constraints, ...(parsed.constraints || {}) },
      runs: parsed.runs || {},
      inspectModels: parsed.inspectModels || {},
      predictModels: parsed.predictModels || {},
      thresholds: parsed.thresholds || {},
      checkpoints: parsed.checkpoints || {},
    };
  } catch {
    return DEFAULTS;
  }
}

const LabContext = createContext(null);

export function LabProvider({ children }) {
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState(null);
  const [state, setState] = useState(loadInitial);
  const stateRef = useRef(state);
  stateRef.current = state;
  const inflight = useRef(new Map());

  const loadMeta = useCallback(() => {
    setMetaError(null);
    api
      .meta()
      .then((m) => setMeta(m))
      .catch((err) => setMetaError(err.message));
  }, []);

  // Live snapshot of the two CSV files (row counts, churn rates). Fetched once
  // here so the hero stat strip and every stage read the same numbers.
  const loadOverview = useCallback(() => {
    setOverviewError(null);
    api
      .overview()
      .then((o) => setOverview(o))
      .catch((err) => setOverviewError(err.message));
  }, []);

  useEffect(() => {
    loadMeta();
    loadOverview();
  }, [loadMeta, loadOverview]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage full or unavailable — the lab still works in memory */
    }
  }, [state]);

  const ratioOrder = useMemo(() => {
    const fromMeta = meta?.engineered?.filter((e) => e.kind === 'ratio').map((e) => e.id);
    return fromMeta && fromMeta.length ? fromMeta : DEFAULT_RATIOS;
  }, [meta]);

  const updateSettings = useCallback((patch) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  }, []);

  const setStrategy = useCallback((strategy) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, strategy } }));
  }, []);

  const toggleFeature = useCallback(
    (id) => {
      setState((prev) => {
        const has = prev.settings.features.includes(id);
        const nextSet = new Set(prev.settings.features);
        if (has) nextSet.delete(id);
        else nextSet.add(id);
        const features = ratioOrder.filter((r) => nextSet.has(r));
        return { ...prev, settings: { ...prev.settings, features } };
      });
    },
    [ratioOrder],
  );

  const setBinNumeric = useCallback((value) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, binNumeric: !!value } }));
  }, []);

  const setProbeModel = useCallback((probeModel) => {
    setState((prev) => ({ ...prev, probeModel }));
  }, []);

  const setCheckpoint = useCallback((stageId, record) => {
    setState((prev) => ({ ...prev, checkpoints: { ...prev.checkpoints, [stageId]: record } }));
  }, []);

  const setInspectModel = useCallback((sig, model) => {
    setState((prev) => ({ ...prev, inspectModels: { ...prev.inspectModels, [sig]: model } }));
  }, []);

  const setPredictModel = useCallback((sig, model) => {
    setState((prev) => ({ ...prev, predictModels: { ...prev.predictModels, [sig]: model } }));
  }, []);

  const setThreshold = useCallback((sig, t) => {
    setState((prev) => ({ ...prev, thresholds: { ...prev.thresholds, [sig]: t } }));
  }, []);

  const setCosts = useCallback((patch) => {
    setState((prev) => ({ ...prev, costs: { ...prev.costs, ...patch } }));
  }, []);

  const toggleConstraint = useCallback((id) => {
    setState((prev) => ({
      ...prev,
      constraints: { ...prev.constraints, [id]: !prev.constraints[id] },
    }));
  }, []);

  const resetLab = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    try {
      window.history.replaceState(null, '', '#stage-brief');
    } catch {
      window.location.hash = '#stage-brief';
    }
    window.location.reload();
  }, []);

  // Run (or fetch from cache) one experiment and store it under runKey.
  const runModel = useCallback((settings, model) => {
    const key = runKey(settings, model);
    const existing = stateRef.current.runs[key];
    if (existing) return Promise.resolve(existing);
    if (inflight.current.has(key)) return inflight.current.get(key);
    const promise = api
      .runExperiment(settings, model)
      .then((run) => {
        setState((prev) => {
          if (prev.runs[key]) return prev;
          return { ...prev, runs: { ...prev.runs, [key]: run } };
        });
        return run;
      })
      .finally(() => {
        inflight.current.delete(key);
      });
    inflight.current.set(key, promise);
    return promise;
  }, []);

  const value = useMemo(() => {
    const settings = state.settings;
    const sig = settingsSig(settings);
    const winnerInfo = pickWinner(settings, state.runs);
    // Drop runs that belong to other configs from the "current" view helpers.
    const currentRuns = {};
    for (const [key, run] of Object.entries(state.runs)) {
      if (key.startsWith(`${sig}::`)) currentRuns[run.config.model] = run;
    }
    return {
      meta,
      metaError,
      loadMeta,
      overview,
      overviewError,
      loadOverview,
      state,
      settings,
      sig,
      currentRuns,
      winnerInfo,
      ratioOrder,
      updateSettings,
      setStrategy,
      toggleFeature,
      setBinNumeric,
      setProbeModel,
      setCheckpoint,
      setInspectModel,
      setPredictModel,
      setThreshold,
      setCosts,
      toggleConstraint,
      resetLab,
      runModel,
      runFor(settingsArg, model) {
        return state.runs[runKey(settingsArg, model)];
      },
    };
  }, [
    meta,
    metaError,
    loadMeta,
    overview,
    overviewError,
    loadOverview,
    state,
    ratioOrder,
    updateSettings,
    setStrategy,
    toggleFeature,
    setBinNumeric,
    setProbeModel,
    setCheckpoint,
    setInspectModel,
    setPredictModel,
    setThreshold,
    setCosts,
    toggleConstraint,
    resetLab,
    runModel,
  ]);

  return <LabContext.Provider value={value}>{children}</LabContext.Provider>;
}

export function useLab() {
  const ctx = useContext(LabContext);
  if (!ctx) throw new Error('useLab must be used inside <LabProvider>');
  return ctx;
}

/* ---------------------------------------------------------------------------
 * Single-page navigation helpers.
 *
 * The whole lab lives on one scroll page. Every stage is a <section> with
 * id="stage-<id>". `navigateTo` pushes a hash deep link (so back/forward and
 * refresh both work) and asks the shell to mount + smoothly scroll to the
 * stage. Scroll-spy keeps the hash in sync with the stage you are reading.
 * ------------------------------------------------------------------------- */

export const NAVIGATE_EVENT = 'churnlab:navigate';

export function routeFromHash(hash = window.location.hash) {
  const raw = String(hash || '')
    .replace(/^#\/?/, '')
    .replace(/^stage-/, '')
    .split(/[?&]/)[0];
  return STAGE_IDS.includes(raw) ? raw : 'brief';
}

export function navigateTo(id) {
  const targetId = STAGE_IDS.includes(id) ? id : 'brief';
  const hash = `#stage-${targetId}`;
  if (window.location.hash !== hash) {
    try {
      window.history.pushState(null, '', hash);
    } catch {
      window.location.hash = hash;
    }
  }
  window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { id: targetId, smooth: true } }));
}

// Legacy hook kept for compatibility: it only mirrors the hash into state and
// never scrolls the page (the shell owns scrolling now).
export function useHashRoute() {
  const [route, setRoute] = useState(() => routeFromHash());
  useEffect(() => {
    const onChange = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onChange);
    window.addEventListener('popstate', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener('popstate', onChange);
    };
  }, []);
  return route;
}

export { configBody };
