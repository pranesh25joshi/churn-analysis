import { useEffect, useState } from 'react';
import { api } from '../../api.js';

export const RATIOS = ['spend_per_month', 'support_calls_per_month', 'delay_per_usage'];
export const MODEL_ORDER = ['logreg', 'gaussian_nb', 'decision_tree', 'random_forest', 'hist_gb', 'xgboost'];
export const OTHER_MODELS = ['gaussian_nb', 'decision_tree', 'random_forest', 'hist_gb', 'xgboost'];

const CLEAN_RAW = { strategy: 'clean_cohort', features: [], binNumeric: false };
const CLEAN_RATIOS = { strategy: 'clean_cohort', features: RATIOS, binNumeric: false };
const CLEAN_BINS_RAW = { strategy: 'clean_cohort', features: [], binNumeric: true };
const CLEAN_BINS_RATIOS = { strategy: 'clean_cohort', features: RATIOS, binNumeric: true };
const ORIG_BINS_RATIOS = { strategy: 'original_split', features: RATIOS, binNumeric: true };

/* The at-risk profile is derived from the live training ranges in /api/meta,
 * exactly like the "At-risk profile" preset in the Lab predictor. */
export function buildAtRiskPayload(meta) {
  const ranges = meta?.ranges?.clean_cohort || {};
  const r = (col) => ranges[col] || { min: 0, max: 1, median: 0.5 };
  const age = r('Age');
  const tenure = r('Tenure');
  const usage = r('Usage Frequency');
  const calls = r('Support Calls');
  const delay = r('Payment Delay');
  const spend = r('Total Spend');
  const last = r('Last Interaction');
  return {
    strategy: 'clean_cohort',
    model: 'logreg',
    features: [...RATIOS].sort(),
    bin_numeric: false,
    threshold: 0.5,
    age: Math.round(age.min + (age.max - age.min) * 0.3),
    gender: 'Male',
    tenure: Math.round(tenure.min + (tenure.max - tenure.min) * 0.12),
    usage_frequency: Math.round(usage.min + (usage.max - usage.min) * 0.1),
    support_calls: Math.round(calls.max),
    payment_delay: Math.round(delay.min + (delay.max - delay.min) * 0.9),
    subscription_type: 'Basic',
    contract_length: 'Monthly',
    total_spend: Math.round((spend.min + (spend.max - spend.min) * 0.15) / 5) * 5,
    last_interaction: Math.round(last.min + (last.max - last.min) * 0.75),
  };
}

/* Progressive loader for the field notes. Each result lands in `data` as soon
 * as the live API answers, so chapters render skeletons first and numbers
 * stream in independently. Every request goes through api.js, which memoises
 * by config so switching Lab <-> Article never asks the backend twice. */
export function useArticleData(meta) {
  const [data, setData] = useState({});
  const [errors, setErrors] = useState({});

  useEffect(() => {
    let alive = true;
    const put = (key, promise) => {
      const tracked = Promise.resolve(promise).then(
        (value) => {
          if (alive) setData((prev) => (prev[key] !== undefined ? prev : { ...prev, [key]: value }));
        },
        (err) => {
          if (alive) setErrors((prev) => ({ ...prev, [key]: err?.message || String(err) }));
        },
      );
      return tracked;
    };

    const load = async () => {
      // Independent overview pieces first.
      put('eda', api.eda());
      put('drift', api.drift());

      // LogReg story: baseline, ratios, bins, then both splits.
      await put('evalNoBins', api.evaluate(CLEAN_RATIOS, 'logreg'));
      await put('runRaw', api.runExperiment(CLEAN_RAW, 'logreg'));
      await put('runRatios', api.runExperiment(CLEAN_RATIOS, 'logreg'));
      await put('runBinsRaw', api.runExperiment(CLEAN_BINS_RAW, 'logreg'));
      await put('runBinsRatios', api.runExperiment(CLEAN_BINS_RATIOS, 'logreg'));
      await put('runOrig', api.runExperiment(ORIG_BINS_RATIOS, 'logreg'));
      await put('evalOrig', api.evaluate(ORIG_BINS_RATIOS, 'logreg'));
      await put('evalCleanBins', api.evaluate(CLEAN_BINS_RATIOS, 'logreg'));

      // One customer, walked through the chosen model.
      await put('predict', api.predict(buildAtRiskPayload(meta)));

      // The other five models for the race chapter.
      for (const id of OTHER_MODELS) {
        // eslint-disable-next-line no-await-in-loop
        await put(`model_${id}`, api.runExperiment(CLEAN_BINS_RATIOS, id));
      }
    };

    load();
    return () => {
      alive = false;
    };
  }, [meta]);

  return { data, errors };
}
