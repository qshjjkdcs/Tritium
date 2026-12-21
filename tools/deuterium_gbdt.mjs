// Lightweight pure-JS multiclass GBDT (softmax boosting with shallow CART regression
// trees fitted to Newton pseudo-residuals). No npm dependencies; deterministic given
// rows/order/options (and seed if subsampling < 1).
import { makeRng, softmax, argmax, round } from './deuterium_util.mjs';

function checkFiniteNumber(value, name, { min = -Infinity, max = Infinity, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`invalid ${name}: ${value}`);
  }
}

function fitRegressionTree(rows, indices, grad, hess, features, { maxDepth, learningRate, minSamplesLeaf, l2, minGain, sortedByFeature }) {
  const nodes = [];
  const build = (subset, depth) => {
    const nodeIndex = nodes.length;
    nodes.push(null);
    let G = 0, H = 0;
    for (const i of subset) { G += grad[i]; H += hess[i]; }
    let best = null;
    if (depth < maxDepth && subset.length >= 2 * minSamplesLeaf) {
      const member = new Uint8Array(rows.length);
      for (const i of subset) member[i] = 1;
      for (const f of features) {
        // Filtering the once-sorted global order gives exactly the same order as
        // sorting this subset per node/class, without repeated O(n log n) work.
        const sorted = [];
        for (const i of sortedByFeature[f]) if (member[i]) sorted.push(i);
        let gLeft = 0, hLeft = 0, countLeft = 0;
        for (let k = 0; k < sorted.length - 1; k++) {
          const i = sorted[k];
          gLeft += grad[i]; hLeft += hess[i]; countLeft++;
          const value = rows[i].features[f];
          const nextValue = rows[sorted[k + 1]].features[f];
          if (value === nextValue) continue;
          const countRight = subset.length - countLeft;
          if (countLeft < minSamplesLeaf || countRight < minSamplesLeaf) continue;
          const gRight = G - gLeft;
          const hRight = H - hLeft;
          const gain = (gLeft * gLeft) / (hLeft + l2) + (gRight * gRight) / (hRight + l2) - (G * G) / (H + l2);
          const threshold = (value + nextValue) / 2;
          if (best === null || gain > best.gain + 1e-15 ||
              (Math.abs(gain - best.gain) <= 1e-15 && (f < best.feature || (f === best.feature && threshold < best.threshold)))) {
            best = { gain, feature: f, threshold };
          }
        }
      }
    }
    if (best === null || !(best.gain > minGain)) {
      nodes[nodeIndex] = { value: learningRate * G / (H + l2) };
      return nodeIndex;
    }
    const left = [], right = [];
    for (const i of subset) {
      if (rows[i].features[best.feature] <= best.threshold) left.push(i); else right.push(i);
    }
    if (left.length === 0 || right.length === 0) {
      nodes[nodeIndex] = { value: learningRate * G / (H + l2) };
      return nodeIndex;
    }
    nodes[nodeIndex] = { feature: best.feature, threshold: best.threshold, left: -1, right: -1 };
    const leftIndex = build(left, depth + 1);
    const rightIndex = build(right, depth + 1);
    nodes[nodeIndex] = { feature: best.feature, threshold: best.threshold, left: leftIndex, right: rightIndex };
    return nodeIndex;
  };
  build(indices, 0);
  return { nodes };
}

export function evaluateTree(nodes, x) {
  let nodeIndex = 0;
  // Bound the walk defensively; malformed trees are rejected by the validator.
  for (let guard = 0; guard <= nodes.length + 1; guard++) {
    const node = nodes[nodeIndex];
    if (node === undefined) throw new Error('invalid tree: node index out of range');
    if (node.value !== undefined) return node.value;
    nodeIndex = x[node.feature] <= node.threshold ? node.left : node.right;
  }
  throw new Error('invalid tree: cycle or depth overflow');
}

export function trainGbdt(input) {
  const {
    rows,
    numClasses = 4,
    rounds = 24,
    maxDepth = 2,
    learningRate = 0.15,
    minSamplesLeaf = 15,
    l2 = 1.0,
    minGain = 1e-7,
    subsample = 1.0,
    featureSubsample = 1.0,
    seed = 20261221,
    labelSmoothing = 0,
    hardExampleGamma = 0,
  } = input || {};
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('trainGbdt: rows must be a non-empty array');
  checkFiniteNumber(numClasses, 'numClasses', { min: 2, max: 64, integer: true });
  checkFiniteNumber(rounds, 'rounds', { min: 1, max: 500, integer: true });
  checkFiniteNumber(maxDepth, 'maxDepth', { min: 1, max: 6, integer: true });
  checkFiniteNumber(learningRate, 'learningRate', { min: 1e-6, max: 1 });
  checkFiniteNumber(minSamplesLeaf, 'minSamplesLeaf', { min: 1, integer: true });
  checkFiniteNumber(l2, 'l2', { min: 0 });
  checkFiniteNumber(minGain, 'minGain', { min: 0 });
  checkFiniteNumber(subsample, 'subsample', { min: 0.05, max: 1 });
  checkFiniteNumber(featureSubsample, 'featureSubsample', { min: 0.05, max: 1 });
  checkFiniteNumber(labelSmoothing, 'labelSmoothing', { min: 0, max: 0.5 });
  checkFiniteNumber(hardExampleGamma, 'hardExampleGamma', { min: 0, max: 10 });

  const N = rows.length;
  const D = rows[0].features.length;
  if (!Number.isInteger(D) || D < 1) throw new Error('trainGbdt: rows need non-empty feature vectors');
  const weights = new Array(N);
  for (let i = 0; i < N; i++) {
    const row = rows[i];
    if (!Array.isArray(row.features) || row.features.length !== D) throw new Error(`trainGbdt: row ${i} feature length mismatch`);
    for (let j = 0; j < D; j++) {
      if (typeof row.features[j] !== 'number' || !Number.isFinite(row.features[j])) {
        throw new Error(`trainGbdt: row ${i} feature ${j} is not a finite number`);
      }
    }
    if (!Number.isInteger(row.label) || row.label < 0 || row.label >= numClasses) throw new Error(`trainGbdt: row ${i} has invalid label`);
    const w = row.weight === undefined ? 1 : row.weight;
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) throw new Error(`trainGbdt: row ${i} has invalid weight`);
    weights[i] = w;
  }

  // Base scores: log smoothed weighted class priors.
  const classWeights = new Array(numClasses).fill(0);
  let totalWeight = 0;
  for (let i = 0; i < N; i++) { classWeights[rows[i].label] += weights[i]; totalWeight += weights[i]; }
  if (!(totalWeight > 0)) throw new Error('trainGbdt: total row weight must be positive');
  const smoothing = 0.5;
  const baseScores = classWeights.map((w) => Math.log((w + smoothing) / (totalWeight + smoothing * numClasses)));

  // F[i][c] = current raw score (logit) for row i, class c.
  const F = rows.map(() => baseScores.slice());
  const rng = makeRng(seed);
  const allIndices = Array.from({ length: N }, (_, i) => i);
  const allFeatures = Array.from({ length: D }, (_, j) => j);
  // Sort each feature once; tree fitting filters these orders instead of
  // re-sorting every node/class (acceleration, identical tie ordering).
  const sortedByFeature = allFeatures.map((f) => allIndices.slice()
    .sort((a, b) => (rows[a].features[f] - rows[b].features[f]) || (a - b)));
  const trees = [];

  for (let round = 0; round < rounds; round++) {
    const probabilities = new Array(N);
    for (let i = 0; i < N; i++) probabilities[i] = softmax(F[i]);
    let roundWeights = weights;
    if (hardExampleGamma > 0) {
      let meanFactor = 0;
      const factors = new Array(N);
      for (let i = 0; i < N; i++) {
        factors[i] = Math.pow(1 - probabilities[i][rows[i].label] + 1e-9, hardExampleGamma);
        meanFactor += factors[i];
      }
      meanFactor /= N;
      roundWeights = weights.map((w, i) => w * factors[i] / meanFactor);
    }

    let active = allIndices;
    if (subsample < 1) {
      active = allIndices.slice();
      for (let i = active.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [active[i], active[j]] = [active[j], active[i]];
      }
      active = active.slice(0, Math.max(1, Math.round(N * subsample)));
    }

    for (let c = 0; c < numClasses; c++) {
      const grad = new Float64Array(N);
      const hess = new Float64Array(N);
      for (const i of active) {
        const p = probabilities[i];
        // Label smoothing uses soft class targets (LLM-style regularisation).
        const y = (rows[i].label === c ? 1 - labelSmoothing : 0) + labelSmoothing / numClasses;
        grad[i] = (y - p[c]) * roundWeights[i];
        hess[i] = Math.max(p[c] * (1 - p[c]), 1e-12) * roundWeights[i];
      }
      let features = allFeatures;
      if (featureSubsample < 1) {
        features = allFeatures.slice();
        for (let i = features.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [features[i], features[j]] = [features[j], features[i]];
        }
        features = features.slice(0, Math.max(1, Math.round(D * featureSubsample))).sort((a, b) => a - b);
      }
      const tree = fitRegressionTree(rows, active, grad, hess, features, { maxDepth, learningRate, minSamplesLeaf, l2, minGain, sortedByFeature });
      tree.classId = c;
      tree.round = round;
      trees.push(tree);
      for (const i of active) F[i][c] += evaluateTree(tree.nodes, rows[i].features);
    }
  }

  return {
    modelType: 'softmax-gbdt',
    numClasses,
    baseScores,
    trees,
    boosting: {
      rounds, maxDepth, learningRate, minSamplesLeaf, l2, minGain, subsample, featureSubsample, seed,
      labelSmoothing, hardExampleGamma, treeCount: trees.length, featureCount: D,
    },
  };
}

export function predictGbdtProbabilities(model, features) {
  if (!Array.isArray(features)) throw new Error('predict: features must be an array');
  return softmax(gbdtLogits(model, features));
}

export function gbdtLogits(model, features) {
  const scores = model.baseScores.slice();
  for (const tree of model.trees) {
    if (tree.classId < 0 || tree.classId >= scores.length) throw new Error('predict: tree classId out of range');
    scores[tree.classId] += evaluateTree(tree.nodes, features);
  }
  return scores;
}

// Classification metrics with an honest baseline. `predict` maps feature vector -> probs.
export function computeClassifierMetrics(rows, predict, categories) {
  const C = categories.length;
  if (!rows || rows.length === 0) return null;
  const confusion = Array.from({ length: C }, () => new Array(C).fill(0));
  let correct = 0, logLoss = 0, brier = 0;
  const confidences = [], correctness = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const p = predict(row.features);
    if (!Array.isArray(p) || p.length !== C) throw new Error('metric predict() returned wrong length');
    let pred = 0;
    let sum = 0;
    for (let c = 0; c < C; c++) {
      if (!(typeof p[c] === 'number' && Number.isFinite(p[c]) && p[c] >= 0)) throw new Error('metric predict() returned invalid probability');
      sum += p[c];
      if (p[c] > p[pred]) pred = c;
    }
    if (Math.abs(sum - 1) > 1e-6) throw new Error('metric predict() probabilities do not sum to 1');
    confusion[row.label][pred]++;
    if (pred === row.label) correct++;
    logLoss += -Math.log(Math.max(1e-15, p[row.label]));
    for (let c = 0; c < C; c++) brier += (p[c] - (c === row.label ? 1 : 0)) ** 2;
    confidences.push(p[pred]);
    correctness.push(pred === row.label ? 1 : 0);
  }
  const n = rows.length;
  const perClass = {};
  const f1s = [];
  for (let c = 0; c < C; c++) {
    const tp = confusion[c][c];
    let support = 0, predictedCount = 0;
    for (let k = 0; k < C; k++) { support += confusion[c][k]; predictedCount += confusion[k][c]; }
    const precision = predictedCount > 0 ? tp / predictedCount : null;
    const recall = support > 0 ? tp / support : null;
    let f1 = null;
    if (support > 0) f1 = (precision !== null && precision + recall > 0) ? (2 * precision * recall) / (precision + recall) : 0;
    perClass[categories[c]] = {
      precision: precision === null ? null : round(precision, 6),
      recall: recall === null ? null : round(recall, 6),
      f1: f1 === null ? null : round(f1, 6),
      support,
      predicted: predictedCount,
    };
    if (support > 0) f1s.push(f1);
  }
  // Expected calibration error, 10 equal-width bins over top-class confidence.
  const bins = 10;
  const binCount = new Array(bins).fill(0);
  const binConf = new Array(bins).fill(0);
  const binAcc = new Array(bins).fill(0);
  for (let i = 0; i < n; i++) {
    const b = Math.min(bins - 1, Math.max(0, Math.floor(confidences[i] * bins)));
    binCount[b]++; binConf[b] += confidences[i]; binAcc[b] += correctness[i];
  }
  let ece = 0;
  for (let b = 0; b < bins; b++) if (binCount[b] > 0) ece += (binCount[b] / n) * Math.abs(binAcc[b] / binCount[b] - binConf[b] / binCount[b]);

  const classCounts = new Array(C).fill(0);
  for (const row of rows) classCounts[row.label]++;
  let majority = 0;
  for (let c = 1; c < C; c++) if (classCounts[c] > classCounts[majority]) majority = c;

  return {
    rows: n,
    accuracy: round(correct / n, 6),
    logLoss: round(logLoss / n, 6),
    brier: round(brier / n, 6),
    macroF1: round(f1s.reduce((a, b) => a + b, 0) / f1s.length, 6),
    ece: round(ece, 6),
    perClass,
    confusionMatrix: confusion,
    baseline: {
      majorityClass: categories[majority],
      majorityAccuracy: round(classCounts[majority] / n, 6),
      uniformLogLoss: round(Math.log(C), 6),
    },
  };
}
