import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api } from './api';
import { pickWinner, runKey, settingsSig } from './lib/format';

const STORAGE_KEY = 'churnlab-v1';
const DEFAULT_RATIOS = ['spend_per_month', 'support_calls_per_month', 'delay_per_usage'];

const DEFAULTS = {
  settings: {
    strategy: 'clean_cohort',
    features: [...DEFAULT_RATIOS],
    binNumeric: false,
  },
  runs: {}, // runKey(settings, model) -> experiment payload
  inspectModels: {}, // pinned cost-test signature -> model id
  predictModels: {}, // pinned predictor signature -> model id
  thresholds: {}, // signature -> last threshold explored
  costs: { fn: 500, fp: 50 },
};

function loadInitial() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) },
      runs: parsed.runs || {},
      inspectModels: parsed.inspectModels || {},
      predictModels: parsed.predictModels || {},
      thresholds: parsed.thresholds || {},
      costs: { ...DEFAULTS.costs, ...(parsed.costs || {}) },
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

  // Cached summary of the two CSV files (row counts, churn rates). Fetched once
  // here so the hero strip and every section read the same numbers.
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

  const clearRuns = useCallback(() => {
    api.clearRunCache();
    setState((prev) => ({ ...prev, runs: {} }));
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
      currentRuns,
      winnerInfo,
      ratioOrder,
      setStrategy,
      toggleFeature,
      setBinNumeric,
      setInspectModel,
      setPredictModel,
      setThreshold,
      setCosts,
      clearRuns,
      runModel,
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
    setStrategy,
    toggleFeature,
    setBinNumeric,
    setInspectModel,
    setPredictModel,
    setThreshold,
    setCosts,
    clearRuns,
    runModel,
  ]);

  return <LabContext.Provider value={value}>{children}</LabContext.Provider>;
}

export function useLab() {
  const ctx = useContext(LabContext);
  if (!ctx) throw new Error('useLab must be used inside <LabProvider>');
  return ctx;
}
