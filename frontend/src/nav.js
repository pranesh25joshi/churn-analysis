import {
  Compass,
  Table2,
  ShieldAlert,
  Spline,
  FlaskConical,
  Swords,
  Microscope,
  SlidersHorizontal,
  Rocket,
  BookOpen,
} from 'lucide-react';

// `forks` is how many parallel ideas live inside a stage - it is drawn as the
// number of limbs splitting off the root at that stage's node on the timeline.
// `branches` names those limbs (revealed on hover). `blurb` is the short
// "why this stage exists" line used in cursor previews and node tooltips.
export const STAGES = [
  {
    id: 'brief',
    num: '00',
    short: 'Brief',
    nav: 'The Brief',
    title: 'The Brief',
    group: 'Diagnose',
    icon: Compass,
    forks: 1,
    branches: ['Diagnose → Build → Decide → Ship'],
    blurb:
      'The loop an ML engineer actually runs: diagnose the data, build honestly, decide with costs, then ship and repeat when the evidence changes.',
  },
  {
    id: 'inspect',
    num: '01',
    short: 'Inspect',
    nav: 'Inspect the Data',
    title: 'Inspect the Data',
    group: 'Diagnose',
    icon: Table2,
    forks: 2,
    branches: ['Shape, types & blank cells', 'Target balance & what to track'],
    blurb:
      'Rows, column roles, missingness and target balance in both real churn CSVs — the five-minute check that prevents hours of wrong modelling.',
  },
  {
    id: 'trust',
    num: '02',
    short: 'Trust',
    nav: 'Trust Check',
    title: 'Trust the Data',
    group: 'Diagnose',
    icon: ShieldAlert,
    forks: 3,
    branches: ['Schema hygiene audit', 'Feature-by-feature drift', 'Cohort strategy decision'],
    blurb:
      'Do the two files even describe the same world? Measure drift, read the shifted rules, and choose which dataset contract you are modelling.',
  },
  {
    id: 'boundary',
    num: '03',
    short: 'Boundary',
    nav: 'Read the Boundary',
    title: 'Read the Boundary',
    group: 'Diagnose',
    icon: Spline,
    forks: 3,
    branches: ['Linearity vs cliffs', 'Distribution shapes', 'Shortlist heading into the Arena'],
    blurb:
      'Read the shape of each feature — slopes or sudden cliffs — and let geometry plus API constraints eliminate model families before you fit them.',
  },
  {
    id: 'features',
    num: '04',
    short: 'Features',
    nav: 'Features & Pipeline',
    title: 'Features & Pipeline',
    group: 'Build',
    icon: FlaskConical,
    forks: 4,
    branches: ['Raw columns baseline', 'Domain ratio features', 'Quantile bins (a geometry fix)', 'One leak-free pipeline per fold'],
    blurb:
      'Turn domain hunches into ratio features, test each one with cross-validation, and chain every step inside a Pipeline so nothing leaks between folds.',
  },
  {
    id: 'arena',
    num: '05',
    short: 'Arena',
    nav: 'Model Arena',
    title: 'Model Arena',
    group: 'Build',
    icon: Swords,
    forks: 6,
    branches: ['LogReg', 'GaussianNB', 'DecisionTree', 'RandomForest', 'HistGB', 'XGBoost'],
    blurb:
      'Race six classifiers on identical folds and features. Ask which generalises, beats the baseline, and stays cheap enough to serve on every API call.',
  },
  {
    id: 'errors',
    num: '06',
    short: 'Errors',
    nav: 'Error Analysis',
    title: 'Read the Mistakes',
    group: 'Decide',
    icon: Microscope,
    forks: 3,
    branches: ['Confusion matrix', 'Calibration & log-loss', 'Mistake-by-mistake drill-down'],
    blurb:
      'Accuracy hides the mistakes. Open the confusion matrix, check whether probabilities can be trusted, and read who the model gets wrong.',
  },
  {
    id: 'threshold',
    num: '07',
    short: 'Threshold',
    nav: 'Threshold & Cost',
    title: 'Threshold & Cost',
    group: 'Decide',
    icon: SlidersHorizontal,
    forks: 2,
    branches: ['Cost curve & break-even', 'Precision, recall and F1'],
    blurb:
      'A probability is not a decision. Price a missed churner against a wasted offer, then slide the threshold to the cut-off you can defend.',
  },
  {
    id: 'predict',
    num: '08',
    short: 'Predict',
    nav: 'Explain & Predict',
    title: 'Explain & Predict',
    group: 'Ship',
    icon: Rocket,
    forks: 3,
    branches: ['Live risk gauge', 'Reasons & risk flags', 'What-if simulator'],
    blurb:
      'Score one customer live: risk gauge, plain-language reasons and what-if levers — served straight from the trained pipeline, not a notebook copy.',
  },
  {
    id: 'recap',
    num: '09',
    short: 'Playbook',
    nav: 'Your Playbook',
    title: 'Your Playbook',
    group: 'Ship',
    icon: BookOpen,
    forks: 1,
    branches: ['The decisions you made, in order'],
    blurb:
      'Your playbook: the choices stored in this browser, the trade-offs they imply, and six habits that travel beyond this churn dataset.',
  },
];

export const STAGE_IDS = STAGES.map((s) => s.id);

export function getStage(id) {
  return STAGES.find((s) => s.id === id) || STAGES[0];
}

export function neighbours(id) {
  const i = STAGES.findIndex((s) => s.id === id);
  return {
    prev: i > 0 ? STAGES[i - 1] : null,
    next: i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1] : null,
  };
}
