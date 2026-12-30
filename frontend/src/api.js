// Thin API client with in-memory caching so repeated views (e.g. switching
// stages) never re-run an experiment or evaluation that already finished.

const BASE = '/api';

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch (err) {
    throw new Error('Cannot reach the Churn Lab API. Is the FastAPI backend running on port 8000?');
  }
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    } catch {
      detail = await res.text().catch(() => '');
    }
    throw new Error(detail || `Request failed with status ${res.status}`);
  }
  return res.json();
}

const get = (path) => request(path);
const post = (path, body) =>
  request(path, { method: 'POST', body: JSON.stringify(body) });

function memo(map, key, fn) {
  if (map.has(key)) return map.get(key);
  const promise = fn().catch((err) => {
    map.delete(key);
    throw err;
  });
  map.set(key, promise);
  return promise;
}

const staticCache = new Map();
const runCache = new Map();
const evalCache = new Map();

export function configBody(cfg, model) {
  return {
    strategy: cfg.strategy,
    model: model ?? cfg.model,
    features: [...(cfg.features || [])].sort(),
    bin_numeric: !!cfg.binNumeric,
  };
}

export function bodyKey(body) {
  return [
    body.strategy,
    body.model,
    [...body.features].sort().join('+') || 'raw',
    body.bin_numeric ? 'bins' : 'nobins',
  ].join('|');
}

export const api = {
  meta: () => memo(staticCache, 'meta', () => get('/meta')),
  overview: () => memo(staticCache, 'overview', () => get('/overview')),
  eda: () => memo(staticCache, 'eda', () => get('/eda')),
  drift: () => memo(staticCache, 'drift', () => get('/drift')),

  runExperiment(cfg, model) {
    const body = configBody(cfg, model);
    return memo(runCache, bodyKey(body), () => post('/experiments/run', body));
  },

  evaluate(cfg, model) {
    const body = configBody(cfg, model);
    return memo(evalCache, `eval:${bodyKey(body)}`, () => post('/evaluate', body));
  },

  predict(payload) {
    return post('/predict', payload);
  },
};
